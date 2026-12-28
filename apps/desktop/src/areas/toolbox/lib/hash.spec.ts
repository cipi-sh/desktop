import { describe, expect, it } from "vitest";

import { toHex, utf8 } from "./encode";
import { hash, hmac } from "./hash";

// The specs run in Node, whose types are not in the project.
const { createHash, createHmac } = (await import(/* @vite-ignore */ "node:crypto" as string)) as Record<string, (...args: string[]) => { update: (text: string) => { digest: (form: string) => string } }>;

const TEXTS = ["", "a", "Cipi", "caffè ☕️", "x".repeat(55), "x".repeat(56), "x".repeat(64), "x".repeat(111), "x".repeat(112), "x".repeat(1000)];

describe("hashes", () => {
  it.each(["md5", "sha1", "sha256", "sha512"] as const)("%s is the one of everybody else", (name) => {
    for (const text of TEXTS) expect(hash(name, text), `${text.length}`).toBe(createHash!(name).update(text).digest("hex"));
  });

  it.each(["md5", "sha1", "sha256", "sha512"] as const)("so is its HMAC (%s)", (name) => {
    for (const key of ["k", "k".repeat(200)]) for (const text of TEXTS) expect(toHex(hmac(name, utf8(key), utf8(text)))).toBe(createHmac!(name, key).update(text).digest("hex"));
  });

  it("CRC-32 is the one of PHP's crc32b", () => {
    expect(hash("crc32", "123456789")).toBe("cbf43926");
    expect(hash("crc32", "")).toBe("00000000");
  });
});
