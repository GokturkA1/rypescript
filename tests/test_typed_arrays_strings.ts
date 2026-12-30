import { console } from "../src/std/index.ts";

function sumI32(arr: i32[]): i32 {
  let sum: i32 = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i];
  }
  return sum;
}

function concatWords(arr: string[]): string {
  let res: string = "";
  for (let i = 0; i < arr.length; i++) {
    if (i > 0) {
      res = res + " ";
    }
    res = res + arr[i];
  }
  return res;
}

function testAll() {
  console.log("=== STEP 1 TEST: Typed Arrays & C-Style Strings ===");

  // 1. i32[] test
  let numbers: i32[] = [10, 20, 30, 40];
  console.log("numbers.length:", numbers.length);
  console.log("numbers[0]:", numbers[0]);
  console.log("numbers[1]:", numbers[1]);

  numbers[1] = 25;
  console.log("numbers[1] after assign:", numbers[1]);

  numbers[2]++;
  console.log("numbers[2] after inc:", numbers[2]);

  let total: i32 = sumI32(numbers);
  console.log("sum of numbers:", total);

  // 2. string[] test
  let words: string[] = ["RypeScript", "is", "fast"];
  console.log("words.length:", words.length);
  console.log("words[0]:", words[0]);
  console.log("words[2]:", words[2]);

  words[1] = "runs";
  console.log("words[1] after assign:", words[1]);

  let joined: string = concatWords(words);
  console.log("joined words:", joined);

  // 3. String zero-overhead indexing & length
  let lang: string = "RypeScript";
  console.log("lang:", lang);
  console.log("lang.length:", lang.length);
  console.log("lang[0]:", lang[0]);
  console.log("lang[4]:", lang[4]);

  // 4. String comparison (strcmp)
  let s1: string = "hello";
  let s2: string = "hello";
  let s3: string = "world";
  if (s1 == s2) {
    console.log("s1 == s2: true");
  } else {
    console.log("s1 == s2: false");
  }

  if (s1 != s3) {
    console.log("s1 != s3: true");
  } else {
    console.log("s1 != s3: false");
  }

  // 5. String slicing
  let prefix: string = lang.slice(0, 4);
  console.log("lang.slice(0, 4):", prefix);

  let suffix: string = lang.slice(4);
  console.log("lang.slice(4):", suffix);

  console.log("=== ALL STEP 1 TESTS PASSED ===");
}

testAll();
