import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";

import { useAsked } from "../ask";
import { called, id, startDb } from "../testDb";
import { connect, workspace, type Workspace } from "../workspace";
import { deleteKeys, lifetime, openKey, parseLifetime, patternOf, redisSpace, scan, send, shortLifetime } from "./store";

const SECOND = 1000;

it.each([
  ["", "*"],
  ["cart", "*cart*"],
  ["user:*", "user:*"],
  ["a\\b", "*a\\\\b*"],
])("looks for %j as %j", (search, pattern) => expect(patternOf(search)).toBe(pattern));

it.each([
  ["90", 90],
  ["15m", 900],
  ["2 h", 7200],
  ["7d", 604_800],
  ["1w", 604_800],
  ["0", null],
  ["-5", null],
  ["soon", null],
])("reads %j as %j seconds", (text, seconds) => expect(parseLifetime(text)).toBe(seconds === null ? null : seconds * SECOND));

it.each([
  [null, "Never expires"],
  [200, "1 s"],
  [312 * SECOND, "5 min 12 s"],
  [5400 * SECOND, "1 h 30 min"],
  [90_000 * SECOND, "1 day 1 h"],
])("writes %j as %j", (ms, text) => expect(lifetime(ms)).toBe(text));

it("has a short way to say it", () => {
  expect([45, 840, 5400, 200_000].map((s) => shortLifetime(s * SECOND))).toEqual(["45s", "14m", "1h", "2d"]);
});

describe("a server", () => {
  let ws: Workspace;
  const start = async (options: Record<string, unknown> = {}, instead: Parameters<typeof startDb>[1] = {}): Promise<void> => {
    await startDb(options, instead);
    ws = workspace(id("harbourRedis"));
    await connect(ws);
    await scan(ws);
    await flushPromises();
  };
  beforeEach(() => start({ dbWritable: true }));

  it("goes on looking when a round finds nothing", async () => {
    const rounds = [
      { keys: [], cursor: "7" },
      { keys: [{ name: "a", kind: "string", ttl_ms: null }], cursor: "9" },
      { keys: [{ name: "a", kind: "string", ttl_ms: null }, { name: "b", kind: "string", ttl_ms: null }], cursor: null },
    ];
    let round = 0;
    await start({}, { redis_scan: () => rounds[round++] });
    const space = redisSpace(ws);
    while (space.cursor !== null) await scan(ws, true);
    expect(space.keys.map((k) => k.name)).toEqual(["a", "b"]);
    expect(called("redis_scan").length).toBe(3);
  });

  it("wants the name typed before many keys go from production", async () => {
    const space = redisSpace(ws);
    const names = space.keys.slice(0, 2).map((k) => k.name);
    const one = deleteKeys(ws, [names[0]!]);
    expect(useAsked().value!.title).toContain("in production");
    expect(useAsked().value!.typeName).toBeUndefined();
    useAsked().value!.answer(false);
    expect(await one).toBe(false);

    const both = deleteKeys(ws, names);
    expect(useAsked().value!.typeName).toBe(ws.opened!.name);
    useAsked().value!.answer(true);
    expect(await both).toBe(true);
    expect(space.keys.map((k) => k.name)).not.toContain(names[0]);
  });

  it("lets go of the key on screen when it is deleted", async () => {
    await openKey(ws, "harbour:cart:1184");
    expect(redisSpace(ws).entries).not.toBeNull();
    const gone = deleteKeys(ws, ["harbour:cart:1184"]);
    useAsked().value!.answer(true);
    await gone;
    expect(redisSpace(ws).selected).toBeNull();
  });

  it("asks before the console runs what can take a lot away", async () => {
    await send(ws, "DBSIZE");
    expect(called("redis_console")).toHaveLength(1);
    const flush = send(ws, "FLUSHALL");
    await flushPromises();
    expect(useAsked().value).toMatchObject({ lines: ["FLUSHALL"], typeName: ws.opened!.name });
    useAsked().value!.answer(false);
    await flush;
    expect(called("redis_console")).toHaveLength(1);
  });
});
