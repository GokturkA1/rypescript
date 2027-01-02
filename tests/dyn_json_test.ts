// tests/dyn_json_test.ts
// std/dyn.ts (Hidden Classes/Shapes, Prototip Zinciri, Inline Cache) ve std/json.ts doğrulama testi.

import { console } from "std/io";
import { exit } from "std/process";
import { equals } from "std/string";
import { abs, isNaN } from "std/math";
import { StringBuilder } from "std/stringbuilder";
import {
  DynContext,
  DynObject,
  DynArray,
  DynIC,
  dynNull,
  dynBool,
  dynNumber,
  dynString,
  dynObject,
  dynArray,
} from "std/dyn";
import { parseJson, stringifyJson } from "std/json";

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    console.log("[FAIL]", msg);
    exit(1);
  }
}

export function main(): i32 {
  console.log("=== DYN & JSON TEST SUITE ===");
  let ctx = new DynContext();

  // 1. Hidden Classes / Shapes paylaşımı
  let a = DynObject.create(ctx, null);
  a.set("x", dynNumber(10.0));
  a.set("y", dynNumber(20.0));

  let b = DynObject.create(ctx, null);
  b.set("x", dynNumber(30.0));
  b.set("y", dynNumber(40.0));

  let c = DynObject.create(ctx, null);
  c.set("y", dynNumber(50.0));
  c.set("x", dynNumber(60.0));

  assert(a.shapeId() === b.shapeId(), "same field order must share shapeId");
  assert(a.shapeId() !== c.shapeId(), "different field order must have different shapeId");
  console.log("  shapeId(a)=" + a.shapeId() + " shapeId(b)=" + b.shapeId() + " shapeId(c)=" + c.shapeId());

  // 2. 3 seviyeli prototip zinciri + shadowing + hasOwn vs has + döngüsel setProto reddi
  let gp = DynObject.create(ctx, null);
  gp.set("kind", dynString("grandparent"));
  gp.set("val", dynNumber(100.0));

  let parent = DynObject.create(ctx, gp);
  parent.set("role", dynString("parent"));

  let child = DynObject.create(ctx, parent);
  assert(equals(child.get("kind").asString(), "grandparent"), "3-level proto lookup kind");
  assert(child.get("val").asNumber() === 100.0, "3-level proto lookup val");
  assert(equals(child.get("role").asString(), "parent"), "2-level proto lookup role");
  assert(child.has("kind") && !child.hasOwn("kind"), "has vs hasOwn on inherited");
  assert(!child.has("missing"), "missing key has false");

  // Shadowing: child.set parent/gp'yi bozmaz
  assert(child.set("val", dynNumber(777.0)), "shadow set");
  assert(child.hasOwn("val"), "child now owns shadowed val");
  assert(child.get("val").asNumber() === 777.0, "child shadowed val");
  assert(gp.get("val").asNumber() === 100.0, "grandparent val untouched");

  // Döngüsel setProto reddedilmeli
  assert(!gp.setProto(child), "cyclic setProto gp->child must fail");
  assert(!child.setProto(child), "self cyclic setProto must fail");

  // 3. deleteOwn ve freeze
  assert(a.deleteOwn("y"), "deleteOwn y");
  assert(!a.hasOwn("y"), "y deleted from a");
  assert(a.hasOwn("x") && a.get("x").asNumber() === 10.0, "x preserved after deleteOwn");
  assert(!a.deleteOwn("nonexistent"), "deleteOwn missing returns false");

  a.freeze();
  assert(a.isFrozen(), "a is frozen");
  assert(!a.set("z", dynNumber(1.0)), "frozen set rejected");
  assert(!a.set("x", dynNumber(99.0)), "frozen overwrite rejected");
  assert(!a.deleteOwn("x"), "frozen deleteOwn rejected");
  assert(!a.setProto(gp), "frozen setProto rejected");
  assert(a.get("x").asNumber() === 10.0, "frozen value unchanged");

  // 4. Inline Cache (DynIC): sıcak döngü hit, shape değişimi miss, setProto & deleteOwn invalidation
  let ic = new DynIC();
  let p1 = DynObject.create(ctx, null);
  p1.set("score", dynNumber(1.0));
  p1.set("tag", dynNumber(2.0));

  let p2 = DynObject.create(ctx, null);
  p2.set("score", dynNumber(3.0));
  p2.set("tag", dynNumber(4.0));

  let sum: f64 = 0.0;
  for (let i: i32 = 0; i < 1000; i = i + 1) {
    sum = sum + ic.get(p1, "score").asNumber();
    sum = sum + ic.get(p2, "score").asNumber();
  }
  assert(sum === 4000.0, "IC hot loop sum");
  assert(ic.misses === 1, "IC should miss once for shared shape");
  assert(ic.hits === 1999, "IC should hit 1999 times");
  console.log("  DynIC hot loop: hits=" + ic.hits + " misses=" + ic.misses);

  // IC set fast path
  let icSet = new DynIC();
  for (let i: i32 = 0; i < 100; i = i + 1) {
    assert(icSet.set(p1, "score", dynNumber(i as f64)), "IC set");
  }
  assert(p1.get("score").asNumber() === 99.0, "IC set final value");
  assert(icSet.hits === 99 && icSet.misses === 1, "IC set hits/misses");

  // Shape değişimi -> IC miss
  let diffShape = DynObject.create(ctx, null);
  diffShape.set("tag", dynNumber(9.0));
  diffShape.set("score", dynNumber(55.0));
  assert(ic.get(diffShape, "score").asNumber() === 55.0, "IC different shape read");
  assert(ic.misses === 2, "IC must miss on different shape");

  // Prototip IC + setProto invalidation (stale read yok!)
  let protoA = DynObject.create(ctx, null);
  protoA.set("v", dynNumber(11.0));
  let protoB = DynObject.create(ctx, null);
  protoB.set("v", dynNumber(22.0));
  let inst = DynObject.create(ctx, protoA);
  let protoIc = new DynIC();
  assert(protoIc.get(inst, "v").asNumber() === 11.0, "proto IC miss A");
  assert(protoIc.get(inst, "v").asNumber() === 11.0, "proto IC hit A");
  assert(protoIc.hits === 1 && protoIc.misses === 1, "proto IC counters A");
  assert(inst.setProto(protoB), "setProto to B");
  assert(protoIc.get(inst, "v").asNumber() === 22.0, "proto IC invalidated after setProto");
  assert(protoIc.misses === 2, "proto IC missed after setProto");

  // deleteOwn invalidation (stale read yok!)
  let delObj = DynObject.create(ctx, null);
  delObj.set("k", dynNumber(42.0));
  let delIc = new DynIC();
  assert(delIc.get(delObj, "k").asNumber() === 42.0, "del IC initial");
  assert(delIc.get(delObj, "k").asNumber() === 42.0, "del IC hit");
  assert(delObj.deleteOwn("k"), "deleteOwn k");
  assert(delIc.get(delObj, "k").isUndefined(), "del IC must return undefined after deleteOwn");

  // 5. DynArray
  let da = new DynArray(2);
  da.push(dynNumber(1.0));
  da.push(dynBool(true));
  da.push(dynString("uc"));
  assert(da.len() === 3, "DynArray len");
  assert(da.get(0).asNumber() === 1.0, "DynArray get 0");
  assert(da.get(1).asBool() === true, "DynArray get 1");
  assert(equals(da.get(2).asString(), "uc"), "DynArray get 2");
  assert(equals(da.pop().asString(), "uc"), "DynArray pop");
  assert(da.len() === 2, "DynArray len after pop");

  // 6. JSON parse + round-trip
  let sample: string = '{"name":"Rype\\nScript","emoji":"\\u00e9","ok":true,"off":false,"empty":null,"neg":-42,"flt":3.25,"sci":1.5e-2,"big":2E+3,"arr":[1,2,{"nested":"a\\"b\\\\c"}]}';
  let parsedRes = parseJson(ctx, sample);
  assert(parsedRes.ok, "JSON parse must succeed");
  let root = parsedRes.value.asObject();
  assert(root !== null, "JSON root is object");
  assert(equals(root.get("name").asString(), "Rype\nScript"), "JSON string escape");
  assert(equals(root.get("emoji").asString(), "\u00e9"), "JSON \\u00e9 UTF-8");
  assert(root.get("ok").asBool() === true, "JSON true");
  assert(root.get("off").asBool() === false, "JSON false");
  assert(root.get("empty").isNull(), "JSON null");
  assert(root.get("neg").asNumber() === -42.0, "JSON negative");
  assert(root.get("flt").asNumber() === 3.25, "JSON float");
  assert(abs(root.get("sci").asNumber() - 0.015) < 0.000001, "JSON sci 1.5e-2");
  assert(root.get("big").asNumber() === 2000.0, "JSON sci 2E+3");
  let jArr = root.get("arr").asArray();
  assert(jArr !== null && jArr.len() === 3, "JSON array len");
  let nestedObj = jArr.get(2).asObject();
  assert(equals(nestedObj.get("nested").asString(), 'a"b\\c'), "JSON nested escaped");

  // Round-trip stringify + re-parse
  let ser: string = stringifyJson(parsedRes.value);
  let reparsed = parseJson(ctx, ser);
  assert(reparsed.ok, "JSON round-trip re-parse must succeed");
  assert(equals(reparsed.value.asObject().get("name").asString(), "Rype\nScript"), "JSON round-trip name");
  assert(equals(reparsed.value.asObject().get("arr").asArray().get(2).asObject().get("nested").asString(), 'a"b\\c'), "JSON round-trip nested");

  // NaN / Infinity -> null
  let zero: f64 = 0.0;
  let one: f64 = 1.0;
  assert(equals(stringifyJson(dynNumber(zero / zero)), "null"), "stringify NaN -> null");
  assert(equals(stringifyJson(dynNumber(one / zero)), "null"), "stringify Infinity -> null");

  // 7. Bozuk JSON ve aşırı derinlik (MAX_DEPTH = 64)
  assert(!parseJson(ctx, "").ok, "empty JSON err");
  assert(!parseJson(ctx, "{bad}").ok, "unquoted key err");
  assert(!parseJson(ctx, "[1,2,]").ok, "trailing comma array err");
  assert(!parseJson(ctx, '{"a":1} junk').ok, "trailing garbage err");
  assert(!parseJson(ctx, "01").ok, "leading zero err");
  assert(!parseJson(ctx, '"unterminated').ok, "unterminated string err");

  let deepSb = new StringBuilder(160);
  for (let i: i32 = 0; i < 66; i = i + 1) deepSb.appendChar(91);
  for (let i: i32 = 0; i < 66; i = i + 1) deepSb.appendChar(93);
  let deepStr: string = deepSb.toString();
  deepSb.dispose();
  assert(!parseJson(ctx, deepStr).ok, "depth > 64 must return Err without stack overflow");

  // Temiz kapanış
  nestedObj.dispose();
  jArr.dispose();
  root.dispose();
  reparsed.value.asObject().get("arr").asArray().get(2).asObject().dispose();
  reparsed.value.asObject().get("arr").asArray().dispose();
  reparsed.value.asObject().dispose();
  da.dispose();
  delObj.dispose();
  inst.dispose();
  protoB.dispose();
  protoA.dispose();
  diffShape.dispose();
  p2.dispose();
  p1.dispose();
  child.dispose();
  parent.dispose();
  gp.dispose();
  c.dispose();
  b.dispose();
  a.dispose();
  ctx.dispose();

  console.log("✓ TÜM DYN & JSON TESTLERİ BAŞARIYLA GEÇTİ!");
  return 0;
}
