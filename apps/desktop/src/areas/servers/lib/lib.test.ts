import { describe, expect, it } from "vitest";

import { suggestName } from "../connections/draft";
import { date, daysUntil, duration, flag, items, size } from "./format";
import { lineTone, matching } from "./lines";
import { serverState } from "./state";

describe("format", () => {
  it.each([
    [0, "0 B"],
    [1536, "1.5 KB"],
    [1024 ** 3 * 40, "40 GB"],
    [1024 ** 4 * 2.5, "2.5 TB"],
    [1024 * 1023.7, "1024 KB"],
    [null, "-"],
  ])("writes %s bytes as %s", (bytes, text) => expect(size(bytes)).toBe(text));

  it.each([[5, "5s"], [62, "1m 2s"], [120, "2m"], [3900, "1h 5m"], [90_000, "1d 1h"], [null, "-"]])("writes %s seconds as %s", (s, text) =>
    expect(duration(s)).toBe(text),
  );

  it("reads every date a server writes", () => {
    expect(date(1_700_000_000)?.toISOString()).toBe("2023-11-14T22:13:20.000Z");
    expect(date("1700000000")?.getTime()).toBe(1_700_000_000_000);
    expect(date("2026-11-27T10:00:00Z")?.toISOString()).toBe("2026-11-27T10:00:00.000Z");
    expect(date("2026-11-27 10:00:00")).not.toBeNull();
    expect([date(""), date("never"), date(null), date(0)]).toEqual([null, null, null, null]);
    expect(daysUntil("2026-11-27T10:00:00Z", Date.parse("2026-11-20T11:00:00Z"))).toBe(6);
  });

  it("splits a pasted list and reads a yes", () => {
    expect(items(" 1.1.1.1, 2.2.2.2\n1.1.1.1 ")).toEqual(["1.1.1.1", "2.2.2.2"]);
    expect([true, "true", 1, "1", "on", false, "false", 0, null].map(flag)).toEqual([true, true, true, true, true, false, false, false, false]);
  });
});

describe("lines", () => {
  it.each([
    ["[2026-11-27] production.ERROR: boom", "error"],
    ['1.2.3.4 - "GET / HTTP/2" 502 "', "error"],
    ["[WARN] low on disk", "warn"],
    ["✓ Deploy completed", "ok"],
    ["$ cipi deploy shop", "prompt"],
    ["0 failures", ""],
    ["plain", ""],
  ])("tells %s", (line, tone) => expect(lineTone(line)).toBe(tone));

  it("keeps the lines with every word", () => {
    expect(matching(["GET /a 200", "POST /a 500", "GET /b 500"], "get 500")).toEqual(["GET /b 500"]);
    expect(matching(["a"], " ")).toEqual(["a"]);
  });
});

describe("connections", () => {
  it.each([
    ["https://web-01.example.com", "web-01"],
    ["https://api.web-01.example.com/", "web-01"],
    ["cipi.example.com:8443", "example"],
    ["example.com", "example"],
    ["https://203.0.113.7", "server-203-0-113-7"],
    ["", ""],
  ])("names %s %s", (url, name) => expect(suggestName(url)).toBe(name));

  it("says how a server is", () => {
    const server = { paused: false, last_error: null, last_seen: null };
    expect(serverState(server).word).toBe("Not checked yet");
    expect(serverState({ ...server, last_error: "x" }).tone).toBe("bad");
    expect(serverState({ ...server, last_error: "x", paused: true }).word).toBe("Paused");
  });
});
