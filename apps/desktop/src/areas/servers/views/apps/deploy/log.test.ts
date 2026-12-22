import { describe, expect, it } from "vitest";

import { bannerOf, endingOf } from "./data";
import { currentPart, deploysOf, partsOf, times } from "./log";

const LOG = [
  "left over",
  "[2026-11-01T10:00:09Z] ===== deploy OK  app=shop release=40 duration=50s exit=0 =====",
  "[2026-11-02T10:00:00Z] ===== deploy start  app=shop trigger=webhook branch=main from-release=40 =====",
  "building",
  "[2026-11-02T10:00:54Z] ===== deploy OK  app=shop release=41 duration=54s exit=0 =====",
  "healthcheck ok",
  "[2026-11-03T10:00:00Z] ===== deploy start  app=shop trigger=panel branch=main from-release=41 =====",
  "migration failed",
  "[2026-11-03T10:00:21Z] ===== deploy FAILED  app=shop release=41 duration=21s exit=1 =====",
  "===== deploy start  app=shop trigger=cli branch=main from-release=41 =====",
  "still going",
];

describe("the deploy log", () => {
  it("cuts the log into deploys, with what follows each", () => {
    const parts = partsOf(LOG);
    expect(parts.map((part) => [part.event, part.release, part.from, part.to])).toEqual([
      ["published", "40", 0, 1],
      ["published", "41", 2, 5],
      ["failed", "41", 6, 8],
    ]);
  });

  it("knows the lines of the one that runs", () => {
    expect(currentPart(LOG)).toEqual(LOG.slice(9));
    expect(currentPart(["no start here"])).toEqual(["no start here"]);
  });

  it("joins the ledger with the runs, a failed one by the release that stayed", () => {
    const records = [
      { seq: 1, ts: "2026-11-02T10:00:54Z", event: "published", release: "41", commit: "3f9c2ab1d0", subject: "Fix the totals", operator: "andrea", ip: "203.0.113.7" },
      { seq: 2, ts: "2026-11-03T10:00:21Z", event: "failed", release: "42", claimed: { actor: "kim", source: "github" } },
    ];
    const runs = [
      { result: "failed", kind: "deploy", release: "41", duration: 21, trigger: "panel" },
      { result: "ok", kind: "deploy", release: "41", duration: 54, trigger: "webhook", branch: "main" },
    ];
    const [failed, live] = deploysOf(records, runs);
    expect(failed).toMatchObject({ event: "failed", release: "42", took: 21, live: false, by: "kim", trigger: "panel" });
    expect(failed?.claimed).toBe("kim through github, as the app reports it");
    expect(live).toMatchObject({ event: "published", took: 54, live: true, commit: "3f9c2ab", by: "andrea", branch: "main" });
  });

  it("works from the runs alone on a server without a ledger", () => {
    const rows = deploysOf(null, [
      { result: "ok", kind: "rollback", release: "41", duration: 4, finished_at: "2026-11-04T10:00:00Z" },
      { result: "ok", kind: "deploy", release: "42", duration: 60 },
      { result: "ok", kind: "deploy", release: "41", duration: 40 },
    ]);
    expect(rows.map((row) => [row.event, row.took, row.live])).toEqual([["rollback", 4, true], ["published", 60, false], ["published", 40, false]]);
    expect(times(rows)).toEqual({ last: 60, average: 50, count: 2 });
    expect(times([])).toBeNull();
  });
});

describe("the state of a deploy", () => {
  it("says who started it and what stays live", () => {
    const banner = bannerOf({ state: "running", current: { trigger: "webhook", branch: "main", from_release: "41", elapsed: 12 } }, 100_000);
    expect(banner?.title).toBe("Deploying, started by a Git push");
    expect(banner?.detail).toContain("Release 41 stays live");
    expect(banner?.startedAt).toBe(88_000);
    expect(bannerOf({ state: "idle" })).toBeNull();
    expect(bannerOf({ state: "interrupted" })?.title).toBe("The last deploy, started by something outside Cipi, did not finish");
  });

  it("says how it ended", () => {
    expect(endingOf({ state: "idle", last: { result: "ok", kind: "deploy", release: "42", duration: 54 } }, "webhook")).toMatchObject({ ok: true, title: expect.stringMatching(/^Deploy finished in 54/), detail: "Release 42 is live. Started by a Git push." });
    expect(endingOf({ state: "idle", last: { result: "failed", kind: "deploy", release: "41" } }, "cli")).toMatchObject({ ok: false, title: "Deploy failed", detail: "Release 41 is still live. Started by the command line." });
    expect(endingOf({ state: "interrupted" }, null).ok).toBe(false);
  });
});
