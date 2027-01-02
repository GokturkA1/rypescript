// stage1/src/frontend/ASTNode.ts
// Hafif, yüksek performanslı ve LLVM JSON C-ABI tabanlı ESTree AST Düğümü
// Platform-bağımsız bağlantı: libbridge (.so / .dll) -L/-l veya hedef bağlayıcı ile bağlanır.

export declare function rts_json_parse(jsonStr: pointer): pointer;
export declare function rts_json_free(doc: pointer): void;
export declare function rts_json_get_root(doc: pointer): pointer;
export declare function rts_json_get_kind(node: pointer): i32;
export declare function rts_json_get_bool(node: pointer): boolean;
export declare function rts_json_get_number(node: pointer): f64;
export declare function rts_json_get_string(doc: pointer, node: pointer): pointer;
export declare function rts_json_object_get(node: pointer, key: pointer): pointer;
export declare function rts_json_array_size(node: pointer): i32;
export declare function rts_json_array_get(node: pointer, idx: i32): pointer;

export class ASTNode {
  doc: pointer;
  rawPtr: pointer;
  idx: number;
  parentArr: ASTNode;

  constructor(doc: pointer, rawPtr: pointer) {
    this.doc = doc;
    this.rawPtr = rawPtr;
    this.idx = -1;
    this.parentArr = null;
  }

  get(key: string): ASTNode {
    if (this.rawPtr === null) return null;
    let p: pointer = rts_json_object_get(this.rawPtr, key as pointer);
    if (p === null) return null;
    if (rts_json_get_kind(p) === 0) return null;
    return new ASTNode(this.doc, p);
  }

  at(idx: number): ASTNode {
    if (this.rawPtr === null) return null;
    let p: pointer = rts_json_array_get(this.rawPtr, idx as i32);
    if (p === null) return null;
    let node = new ASTNode(this.doc, p);
    node.idx = idx;
    node.parentArr = this;
    return node;
  }

  size(): number {
    if (this.rawPtr === null) return 0;
    return rts_json_array_size(this.rawPtr) as number;
  }

  asString(): string {
    if (this.rawPtr === null || this.doc === null) return "";
    let p: pointer = rts_json_get_string(this.doc, this.rawPtr);
    if (p === null) return "";
    // Doküman ömrü sona erdikten (rts_json_free) sonra use-after-free olmaması için kopyala
    let len: number = 0;
    while (ptr_read_u8(p, len) !== 0) {
      len = len + 1;
    }
    if (len === 0) return "";
    let copy: pointer = malloc(len + 1);
    if (copy === null) return "";
    for (let i: number = 0; i < len; i++) {
      ptr_write_u8(copy, i, ptr_read_u8(p, i));
    }
    ptr_write_u8(copy, len, 0);
    return copy as string;
  }

  getString(key: string): string {
    let child = this.get(key);
    if (child === null) return "";
    return child.asString();
  }

  asNumber(): number {
    if (this.rawPtr === null) return 0;
    return rts_json_get_number(this.rawPtr) as number;
  }

  asBoolean(): boolean {
    if (this.rawPtr === null) return false;
    return rts_json_get_bool(this.rawPtr);
  }

  kindInt(): number {
    if (this.rawPtr === null) return 0;
    return rts_json_get_kind(this.rawPtr) as number;
  }

  // --- ESTREE ÖZELLİK VE GETTER KÖPRÜLERİ ---

  get type(): string {
    return this.getString("type");
  }

  get name(): string {
    return this.getString("name");
  }

  get operator(): string {
    return this.getString("operator");
  }

  get kind(): string {
    return this.getString("kind");
  }

  get computed(): boolean {
    let c = this.get("computed");
    return c !== null ? c.asBoolean() : false;
  }

  get isStatic(): boolean {
    let s = this.get("static");
    return s !== null ? s.asBoolean() : false;
  }

  get isDeclare(): boolean {
    let d = this.get("declare");
    return d !== null ? d.asBoolean() : false;
  }

  get isAsync(): boolean {
    let a = this.get("async");
    return a !== null ? a.asBoolean() : false;
  }

  get prefix(): boolean {
    let pr = this.get("prefix");
    return pr !== null ? pr.asBoolean() : false;
  }

  get id(): ASTNode {
    return this.get("id");
  }

  get callee(): ASTNode {
    return this.get("callee");
  }

  get argument(): ASTNode {
    return this.get("argument");
  }

  get left(): ASTNode {
    return this.get("left");
  }

  get right(): ASTNode {
    return this.get("right");
  }

  get test(): ASTNode {
    return this.get("test");
  }

  get consequent(): ASTNode {
    return this.get("consequent");
  }

  get alternate(): ASTNode {
    return this.get("alternate");
  }

  get init(): ASTNode {
    return this.get("init");
  }

  get update(): ASTNode {
    return this.get("update");
  }

  get body(): ASTNode {
    return this.get("body");
  }

  get expression(): ASTNode {
    return this.get("expression");
  }

  get superClass(): ASTNode {
    return this.get("superClass");
  }

  get object(): ASTNode {
    return this.get("object");
  }

  get property(): ASTNode {
    return this.get("property");
  }

  get declaration(): ASTNode {
    return this.get("declaration");
  }

  get key(): ASTNode {
    return this.get("key");
  }

  get valNode(): ASTNode {
    return this.get("value");
  }

  get returnType(): ASTNode {
    return this.get("returnType");
  }

  get typeAnnotation(): ASTNode {
    return this.get("typeAnnotation");
  }

  get typeName(): ASTNode {
    return this.get("typeName");
  }

  get strVal(): string {
    let v = this.get("value");
    return v !== null ? v.asString() : "";
  }

  get numVal(): number {
    let v = this.get("value");
    return v !== null ? v.asNumber() : 0;
  }

  get boolVal(): boolean {
    let v = this.get("value");
    return v !== null ? v.asBoolean() : false;
  }

  get raw(): string {
    let r = this.get("raw");
    if (r !== null) return r.asString();
    let v = this.get("value");
    if (v !== null) return v.asString();
    return "";
  }

  get isLiteralString(): boolean {
    if (this.type === "StringLiteral") return true;
    if (this.type === "Literal") {
      let v = this.valNode;
      if (v !== null) {
        return v.kindInt() === 3;
      }
    }
    return false;
  }

  get isLiteralNumber(): boolean {
    if (this.type === "NumericLiteral") return true;
    if (this.type === "Literal") {
      let v = this.valNode;
      if (v !== null) {
        return v.kindInt() === 2;
      }
    }
    return false;
  }

  get isLiteralBoolean(): boolean {
    if (this.type === "BooleanLiteral") return true;
    if (this.type === "Literal") {
      let v = this.valNode;
      if (v !== null) {
        return v.kindInt() === 1;
      }
    }
    return false;
  }

  get isLiteralNull(): boolean {
    if (this.type === "NullLiteral") return true;
    if (this.type === "Literal") {
      let v = this.valNode;
      if (v === null) return true;
      return v.kindInt() === 0;
    }
    return false;
  }

  // --- BAĞLI LİSTE VE ÇOCUK DÜĞÜM BENZETİMİ ---

  get firstChild(): ASTNode {
    let t = this.type;
    let arr: ASTNode = null;
    if (t === "Program" || t === "BlockStatement" || t === "ClassBody" || t === "TSModuleBlock") {
      arr = this.get("body");
    } else if (t === "FunctionDeclaration" || t === "TSDeclareFunction" || t === "FunctionExpression" || t === "ArrowFunctionExpression") {
      arr = this.get("params");
    } else if (t === "CallExpression" || t === "NewExpression") {
      arr = this.get("arguments");
    } else if (t === "VariableDeclaration") {
      arr = this.get("declarations");
    } else if (t === "ArrayExpression") {
      arr = this.get("elements");
    } else if (t === "SequenceExpression") {
      arr = this.get("expressions");
    }
    if (arr !== null) {
      if (arr.size() > 0) {
        return arr.at(0);
      }
    }
    return null;
  }

  get next(): ASTNode {
    if (this.parentArr !== null) {
      if (this.idx >= 0) {
        let nextIdx = this.idx + 1;
        if (nextIdx < this.parentArr.size()) {
          return this.parentArr.at(nextIdx);
        }
      }
    }
    return null;
  }

  get childCount(): number {
    let t = this.type;
    let arr: ASTNode = null;
    if (t === "Program" || t === "BlockStatement" || t === "ClassBody" || t === "TSModuleBlock") {
      arr = this.get("body");
    } else if (t === "FunctionDeclaration" || t === "TSDeclareFunction" || t === "FunctionExpression" || t === "ArrowFunctionExpression") {
      arr = this.get("params");
    } else if (t === "CallExpression" || t === "NewExpression") {
      arr = this.get("arguments");
    } else if (t === "VariableDeclaration") {
      arr = this.get("declarations");
    } else if (t === "ArrayExpression") {
      arr = this.get("elements");
    } else if (t === "SequenceExpression") {
      arr = this.get("expressions");
    }
    if (arr !== null) {
      return arr.size();
    }
    return 0;
  }
}

export class ASTDoc {
  doc: pointer;
  root: ASTNode;

  constructor(jsonStr: string) {
    this.doc = rts_json_parse(jsonStr as pointer);
    if (this.doc !== null) {
      let r: pointer = rts_json_get_root(this.doc);
      this.root = new ASTNode(this.doc, r);
    } else {
      this.root = null;
    }
  }

  dispose(): void {
    if (this.doc !== null) {
      rts_json_free(this.doc);
      this.doc = null;
      this.root = null;
    }
  }
}
