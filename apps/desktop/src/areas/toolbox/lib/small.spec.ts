import { describe, expect, it } from "vitest";

import { readAddress, withQuery } from "./address";
import { advice, letters, octal, readMode, specialOf } from "./chmod";
import { toBase64, utf8 } from "./encode";
import { appKey, madeAt, password, ulid, uuid4, uuid7, versionOf } from "./generate";
import { hmac } from "./hash";
import { readToken, signedWith, standing } from "./jwt";
import { onlyInPhp, readPattern, run } from "./regex";
import { CASES, compare, countText, LINES, slug } from "./text";
import { forms, readMoment, week } from "./time";

describe("generated values", () => {
  it("have the shape they should", () => {
    expect(uuid4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const now = Date.UTC(2026, 3, 20, 17);
    expect(madeAt(uuid7(now))?.getTime()).toBe(now);
    expect(madeAt(ulid(now))?.getTime()).toBe(now);
    expect(ulid()).toHaveLength(26);
    expect(madeAt(uuid4())).toBeNull();
    expect(atob(appKey().slice(7))).toHaveLength(32);
  });

  it("a password has each kind of character, and none that look alike", () => {
    for (let i = 0; i < 50; i++) {
      const made = password(12, true);
      expect(made).toHaveLength(12);
      expect(made).toMatch(/[a-z]/i);
      expect(made).toMatch(/\d/);
      expect(made).not.toMatch(/[0O1lI]/);
    }
    expect(password(20, false)).toMatch(/^[a-z0-9]+$/i);
  });
});

describe("tokens", () => {
  const make = (payload: object, secret: string, alg = "HS256"): string => {
    const part = (v: object): string => toBase64(utf8(JSON.stringify(v)), true);
    const signed = `${part({ alg, typ: "JWT" })}.${part(payload)}`;
    return `${signed}.${toBase64(hmac("sha256", utf8(secret), utf8(signed)), true)}`;
  };

  it("are read, and checked with their secret", () => {
    const token = readToken(`Bearer ${make({ sub: "1", name: "Zoë", exp: 2000 }, "secret")}`);
    expect(token.payload.name).toBe("Zoë");
    expect(signedWith(token, "secret")).toBe(true);
    expect(signedWith(token, "other")).toBe(false);
    expect(standing(token, 1_999_000).tone).toBe("ok");
    expect(standing(token, 2_000_000).text).toContain("expired");
  });

  it("without a signature are nobody's", () => {
    expect(standing(readToken(make({}, "", "none"))).tone).toBe("bad");
    expect(signedWith(readToken(make({}, "x", "RS256")), "x")).toBeNull();
    expect(() => readToken("a.b")).toThrow("three parts");
    expect(() => readToken("a.b.c")).toThrow("first part");
  });
});

describe("dates", () => {
  it("are read however they are written", () => {
    const at = Date.UTC(2026, 3, 20, 17, 0, 0);
    for (const text of ["1776704400", "1776704400000", "1776704400000000", "2026-04-20T17:00:00Z", "2026-04-20 17:00", "20/04/2026 17:00", "Mon, 20 Apr 2026 17:00:00 GMT"]) expect(readMoment(text, true).getTime(), text).toBe(at);
    expect(readMoment("now", true, 5).getTime()).toBe(5);
    expect(() => readMoment("2026-02-30", true)).toThrow("no such date");
    expect(() => readMoment("soon", true)).toThrow("not a date");
  });

  it("are written in every form", () => {
    const all = Object.fromEntries(forms(new Date("2026-01-01T00:00:00Z"), Date.UTC(2026, 0, 3)).map((f) => [f.label, f.value]));
    expect(all["Seconds"]).toBe("1767225600");
    expect(all["Database, in UTC"]).toBe("2026-01-01 00:00:00");
    expect(all["From now"]).toBe("2 days ago");
    expect(week(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53");
  });
});

describe("text", () => {
  it("changes its case", () => {
    const all = Object.fromEntries(CASES.map((c) => [c.id, c.make("userID and HTMLParser-name")]));
    expect(all).toMatchObject({ camel: "userIdAndHtmlParserName", studly: "UserIdAndHtmlParserName", snake: "user_id_and_html_parser_name", kebab: "user-id-and-html-parser-name", constant: "USER_ID_AND_HTML_PARSER_NAME" });
    // As Str::slug() answers.
    expect(slug("Perché no? Città & Söhne_2 me@here")).toBe("perche-no-citta-sohne-2-me-at-here");
    expect(slug("a+b/c.d  æ ß ø đ ł")).toBe("abcd-ae-ss-o-d-l");
  });

  it("is counted and tidied", () => {
    expect(countText("caffè ☕\ndue")).toEqual({ characters: 11, words: 3, lines: 2, bytes: 14 });
    const make = (id: string, text: string): string | undefined => LINES.find((l) => l.id === id)?.make(text);
    expect(make("sort", "b10\nb9\na")).toBe("a\nb9\nb10");
    expect(make("unique", "a\nb\na")).toBe("a\nb");
    expect(make("join", " a \n\nit's")).toBe("'a', 'it\\'s'");
  });

  it("is compared line by line", () => {
    const told = compare("a\nb\nc\nd", "a\nx\nc\nd\ne").map((l) => `${{ same: " ", added: "+", removed: "-" }[l.kind]}${l.text}${l.before ?? ""}/${l.after ?? ""}`);
    expect(told).toEqual([" a1/1", "-b2/", "+x/2", " c3/3", " d4/4", "+e/5"]);
    expect(compare("same", "same").every((l) => l.kind === "same")).toBe(true);
  });
});

describe("patterns", () => {
  it("find with groups and replace", () => {
    const found = run({ pattern: "(?P<user>\\w+)@(\\w+)", flags: "g", text: "me@here you@there", replacement: "\\2 ${1}" });
    expect(found.matches.map((m) => [m.text, m.at])).toEqual([["me@here", 0], ["you@there", 8]]);
    expect(found.matches[0]?.groups).toEqual([{ name: "1 user", text: "me" }, { name: "2", text: "here" }]);
    expect(found.replaced).toBe("here me there you");
    expect(run({ pattern: "x*", flags: "", text: "a", replacement: null }).matches).toHaveLength(2);
    expect(run({ pattern: ".", flags: "", text: "a".repeat(900), replacement: null }).more).toBe(true);
  });

  it("replace as preg_replace does, and not as JavaScript", () => {
    const put = (replacement: string): string | null => run({ pattern: "(?<user>\\w+)@(\\w+)", flags: "", text: "me@here", replacement }).replaced;
    expect([put("<$0>"), put("<\\0>"), put("$$1"), put("$&"), put("$<user>"), put("$9"), put("")]).toEqual(["<me@here>", "<me@here>", "$me", "$&", "me", "", ""]);
  });

  it("number their groups past brackets that are not groups", () => {
    const groups = (pattern: string, text: string): string[] => run({ pattern, flags: "", text, replacement: null }).matches[0]!.groups.map((g) => g.name);
    expect(groups("\\((?:a)[(](?<x>b)(?<!q)(c)", "(a(bc")).toEqual(["1 x", "2"]);
  });

  it("are taken out of the delimiters of PHP", () => {
    expect(readPattern("/^a\\/b$/i", "m")).toEqual({ pattern: "^a\\/b$", flags: "mi" });
    expect(readPattern("#a\\#b#", "")).toEqual({ pattern: "a#b", flags: "" });
    expect(readPattern("a/b", "g")).toEqual({ pattern: "a/b", flags: "g" });
    expect(() => readPattern("/a/x", "")).toThrow("modifier x");
    expect(onlyInPhp("(?>a)")).toContain("atomic");
    expect(onlyInPhp("a+b")).toBeNull();
  });
});

describe("permissions and addresses", () => {
  it("reads digits and letters", () => {
    expect(letters(readMode("0755")!)).toBe("rwxr-xr-x");
    expect(octal(readMode("-rw-r-----@")!)).toBe("640");
    expect(readMode("888")).toBeNull();
    expect(advice(readMode("777")!).tone).toBe("bad");
    expect(advice(readMode("600")!).text).toContain(".env");
  });

  it("keeps setuid, setgid and sticky", () => {
    expect(letters(readMode("2775")!)).toBe("rwxrwsr-x");
    expect(octal(readMode("drwxrwsr-x 5 me www 160 Apr 20 10:00 storage")!)).toBe("2775");
    expect(octal(readMode("rwxrwxrwt")!)).toBe("1777");
    expect(octal(readMode("chmod -R 755 storage")!)).toBe("755");
    expect(specialOf(readMode("2775")!)).toContain("group");
    expect(specialOf(readMode("755")!)).toBeNull();
  });

  it("does not take a port for a scheme, nor lose a second #", () => {
    const parts = Object.fromEntries(readAddress("localhost:3000?x=1").rows.map((r) => [r.label, r.value]));
    expect(parts).toMatchObject({ Host: "localhost", Port: "3000" });
    expect(withQuery("https://a.test/?a=1#/one#two", [{ name: "a", value: "2" }])).toBe("https://a.test/?a=2#/one#two");
  });

  it("says which UUID it is", () => {
    expect([versionOf(uuid4()), versionOf(uuid7()), versionOf("x"), versionOf(ulid())]).toEqual([4, 7, null, null]);
  });

  it("takes an address apart and puts it together", () => {
    const { rows, query } = readAddress("https://me:p%40ss@shop.example.com:8443/a%20b?x=1&x=2&y=#top");
    expect(Object.fromEntries(rows.map((r) => [r.label, r.value]))).toEqual({ Scheme: "https", User: "me", Password: "p@ss", Host: "shop.example.com", Port: "8443", Path: "/a b", Fragment: "top" });
    expect(query).toEqual([{ name: "x", value: "1" }, { name: "x", value: "2" }, { name: "y", value: "" }]);
    expect(withQuery("https://a.test/p?old=1#top", [{ name: "q", value: "a b" }])).toBe("https://a.test/p?q=a+b#top");
    expect(readAddress("shop.test:8080/x").rows.find((r) => r.label === "Port")?.value).toBe("8080");
  });
});
