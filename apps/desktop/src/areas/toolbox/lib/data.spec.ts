import { describe, expect, it } from "vitest";

import { read, readJson, toJson, toPhp } from "./data";

describe("JSON and PHP", () => {
  it("writes an array as Pint does", () => {
    expect(toPhp({ name: "It's", list: [1, 2.5], none: null, yes: true, empty: [], "3": "a\nb$" })).toBe(
      "[\n    3 => \"a\\nb\\$\",\n    'name' => 'It\\'s',\n    'list' => [\n        1,\n        2.5,\n    ],\n    'none' => null,\n    'yes' => true,\n    'empty' => [],\n]",
    );
  });

  it("reads what it writes, and what people write", () => {
    const data = { a: [1, "due", null], "b'c": { d: false, e: "x\\y" } };
    expect(read(toPhp(data))).toEqual({ data, from: "php" });
    expect(read("<?php\n\nreturn array(\n  'a' => 1, // one\n  \"b\" => -2.5e3, # two\n  /* three */ 'c' => TRUE,\n);").data).toEqual({ a: 1, b: -2500, c: true });
    expect(read("$x = ['a', 'b' => 1, 'c'];").data).toEqual({ "0": "a", b: 1, "1": "c" });
    expect(read("[5 => 'a', 'b']").data).toEqual({ "5": "a", "6": "b" });
  });

  it("runs nothing", () => {
    expect(() => read("['a' => env('APP_KEY')]")).toThrow("line 1");
    expect(() => read('["a" => "$secret"]')).toThrow("variable");
    expect(() => read("[1, 2] => 3")).toThrow();
  });

  it("changes nothing but the spaces when it tidies", () => {
    const text = '{"10":"ten","2":"two","id":12345678901234567890,"price":1.0,"big":1e400}';
    expect(toJson(readJson(text), 0).replace(/\n| (?=\S)/g, "")).toBe(text);
    expect(toJson(read(text).data)).toContain('"id": 12345678901234567890,\n    "price": 1.0,');
  });

  it("says the line where JSON breaks", () => {
    expect(() => read('{\n  "a": 1,\n  "b": oops\n}')).toThrow("line 3");
  });

  it("says where JSON breaks", () => {
    expect(() => read('{"a": 1,}')).toThrow(/not JSON/);
    expect(() => read("")).toThrow("nothing");
    expect(toJson(read('{"b":1,"a":[]}').data)).toBe('{\n    "b": 1,\n    "a": []\n}');
  });
});
