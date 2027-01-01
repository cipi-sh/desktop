import { describe, expect, it } from "vitest";

import { TOOLS } from "../tools";
import { asText, detect } from "./detect";
import { toBase64, utf8 } from "./encode";
import { ulid, uuid4, uuid7 } from "./generate";

/** The tools it offers, in order. */
const tools = (text: string): string[] => detect(text).map((s) => s.tool);
const what = (text: string): string | undefined => detect(text)[0]?.what;
const part = (value: object): string => toBase64(utf8(JSON.stringify(value)), true);
const JWT = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: "1042" })}.c2lnbmVk`;

describe("what was pasted", () => {
  it.each([
    ["a token", JWT, ["jwt"]],
    ["a token of a header", `Authorization: Bearer ${JWT}`, ["jwt"]],
    ["JSON", '{"name": "Shop", "tags": []}', ["json", "compare"]],
    ["JSON in lines", '[\n  {"id": 1}\n]', ["json", "compare"]],
    ["a PHP array", "['name' => 'Shop']", ["json"]],
    ["a PHP file", "<?php\n\nreturn [\n    'debug' => true,\n];", ["json"]],
    ["a curl command", "curl https://api.example.com/orders", ["curl", "request"]],
    ["a curl command in lines", "curl -X POST \\\n  -H 'Accept: application/json' \\\n  https://api.example.com/orders", ["curl", "request"]],
    ["a curl command with its prompt", "$ curl -I localhost:8000", ["curl", "request"]],
    ["a line of cron", "*/5 * * * *", ["cron"]],
    ["a line of a crontab", "30 9 * * mon-fri cd /srv/shop && php artisan reports:send", ["cron"]],
    ["a name of cron", "@daily", ["cron"]],
    ["a page", "https://example.com/blog", ["site", "request", "address", "certificate", "domain"]],
    ["an address with a query", "https://example.com/search?q=boots&page=2", ["address", "site", "request", "certificate", "domain"]],
    ["the address of an API", "https://shop.test/api/orders", ["request", "address", "site", "certificate"]],
    ["an address without TLS", "http://example.com", ["site", "request", "address", "domain"]],
    ["an address without a scheme", "example.com/blog", ["site", "request", "address", "certificate", "domain"]],
    ["the address of a database", "mysql://root@127.0.0.1:3306/shop", ["address"]],
    ["a domain", "example.com", ["domain", "site", "certificate", "ports"]],
    ["a domain that looks like a script", "cipi.sh", ["domain", "site", "certificate", "ports"]],
    ["a local site", "shop.test", ["site", "certificate", "request"]],
    ["an e-mail address", "ada@example.com", ["domain"]],
    ["an e-mail address with a name", "Ada Lovelace <ada@example.com>", ["domain"]],
    ["seconds", "1776704400", ["time"]],
    ["milliseconds", "1776704400000", ["time"]],
    ["an ISO date", "2026-04-20T17:00:00.000Z", ["time"]],
    ["a date of a database", "2026-04-20 17:00:00", ["time"]],
    ["a date", "2026-04-20", ["time"]],
    ["a date of a header", "Mon, 20 Apr 2026 17:00:00 GMT", ["time"]],
    ["bcrypt", "$2y$12$89lLrPPIl4i3syr.kE86EOmZr/op1vy6h/ULb1k3033enlYC9/5eW", ["password"]],
    ["Argon2", "$argon2id$v=19$m=65536,t=4,p=1$Sk9MUmhvLkFmamVBUUg1dg$zNIkU2r2iiLmGSffsW/xkavviylQbOk7QyyD9YTN8Sc", ["password"]],
    ["MD5", "5d41402abc4b2a76b9719d911017c592", ["hash"]],
    ["the signature of a webhook", "sha256=2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", ["hash"]],
    ["SHA-512", "ab".repeat(64), ["hash"]],
    ["Base64", "Q2lhbywgbW9uZG8h", ["encode"]],
    ["Base64 with its padding", "aGVsbG8=", ["encode"]],
    ["text for a URL", "caff%C3%A8%20e%20latte", ["encode"]],
    ["HTML entities", "Tom &amp; Jerry", ["encode"]],
    ["Unicode escapes", "caff\\u00e8", ["encode"]],
    ["hexadecimal", "48656c6c6f2c20776f726c64", ["encode"]],
    ["a mode", "0644", ["chmod"]],
    ["the letters of a mode", "-rw-r--r--", ["chmod"]],
    ["a line of ls", "drwxr-xr-x  5 me  staff  160 Apr 20 17:00 storage", ["chmod"]],
    ["a pattern", "/^\\d{4}-\\d{2}$/i", ["regex"]],
    ["a pattern between others", "#/posts/(\\d+)#", ["regex"]],
    ["a folder", "/Users/me/Sites/shop", ["project"]],
    ["a folder with a space", "/Users/me/My Sites/shop/", ["project"]],
    ["a folder of Windows", "C:\\Users\\me\\shop", ["project"]],
    ["a port", "3306", ["ports"]],
    ["a port of nobody", "4321", ["ports"]],
    ["a host and a port", "localhost:5173", ["ports", "request"]],
    ["a host and a port with TLS", "mail.example.com:993", ["ports", "certificate"]],
    ["an IP address", "192.168.1.10", ["ports", "request"]],
    ["a UUID", uuid4(), ["keys"]],
    ["a UUID 7", uuid7(), ["keys"]],
    ["a ULID", ulid(), ["keys"]],
    ["some lines", "banana\napple\nbanana", ["text", "compare", "hash"]],
  ])("knows %s", (_, text, expected) => {
    expect(tools(text)).toEqual(expected);
    expect(tools(`  ${text}\n`)).toEqual(expected);
  });

  it.each(["json", "base64", "sha256", "cron", "port", "curl", "curl to laravel", "UUID 7", "dns", "a", "7", "php array", "regular expressions", "node.js", "readme.md", "app.php", "composer.lock", "iPhone", "MariaDB", "deadbeef", "laravel_session", "my-branch-name-2", "getUserById", "17:00", "http", "https://", "/", "//", "999999", "10.0", "8.3.6", "return policy", "what is an mx record", "password_hash"])(
    "leaves %s to the search",
    (words) => {
      expect(detect(words)).toEqual([]);
    },
  );

  it("says both things a number can be, the likelier first", () => {
    expect(tools("755")).toEqual(["chmod", "ports"]);
    expect(tools("443")).toEqual(["ports"]);
    expect(what("443")).toBe("the port of HTTPS");
    expect(tools("321")).toEqual(["ports", "chmod"]);
  });

  it("finds the mistake in JSON instead of saying nothing", () => {
    expect(detect('{"name": "Shop",}')).toEqual([{ tool: "json", what: "JSON with a mistake", act: "See where it breaks", text: '{"name": "Shop",}' }]);
  });

  it("gives each tool what it needs, and no more", () => {
    expect(detect("Ada <ada@shop.example.com>")[0]?.text).toBe("shop.example.com");
    expect(detect("/srv/shop/.env")[0]?.text).toBe("/srv/shop");
    expect(detect("file:///srv/my%20shop/composer.json")[0]).toMatchObject({ tool: "project", text: "/srv/my shop" });
    expect(detect("-rw-r--r--  1 me staff  10 Apr 20 17:00 .env")[0]?.text).toBe("-rw-r--r--");
  });

  it("offers to decode an address that has something encoded", () => {
    expect(tools("https://example.com/?next=%2Fcart")).toContain("encode");
  });

  it("only names tools that are there, each once", () => {
    for (const text of [JWT, "https://a.example/?b=%20c", "example.com", "755", "a\nb", "curl a.example"]) {
      const found = [...detect(text), ...asText(text)];
      for (const { tool } of found) expect(TOOLS.some((t) => t.id === tool), tool).toBe(true);
      expect(new Set(tools(text)).size).toBe(tools(text).length);
    }
  });
});
