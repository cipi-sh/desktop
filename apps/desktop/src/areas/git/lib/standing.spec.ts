import { describe, expect, it } from "vitest";

import type { Branch } from "../api";
import { remoteTip, standingOf } from "./standing";
import type { Target } from "./targets";

const branch = (over: Partial<Branch>): Branch =>
  ({ name: "main", remote: null, head: "aaaaaaa1", upstream: "origin/main", gone: false, ahead: 0, behind: 0, ...over }) as Branch;
const onRemote = (name: string, head: string): Branch => branch({ name: `origin/${name}`, remote: "origin", head, upstream: null });
const target = (over: Partial<Target>): Target => ({
  server: { id: "a", name: "web-1", production: true },
  app: "shop",
  env: "production",
  branch: "main",
  domain: "shop.example.com",
  previewOf: null,
  live: { commit: "aaaaaaa1", subject: "First", at: "2026-11-01T10:00:00Z" },
  problem: null,
  ...over,
});

describe("remoteTip", () => {
  it("is what the remote has, not what is here", () => {
    expect(remoteTip([branch({ head: "bbb", ahead: 1 }), onRemote("main", "aaa")], "main")).toBe("aaa");
  });

  it("knows a branch that is only on the remote", () => {
    expect(remoteTip([onRemote("staging", "ccc")], "staging")).toBe("ccc");
  });

  it("is unknown for a branch that was never pushed", () => {
    expect(remoteTip([branch({ name: "idea", upstream: null })], "idea")).toBeNull();
  });
});

describe("standingOf", () => {
  const branches = [branch({}), onRemote("main", "aaaaaaa1")];

  it.each([
    ["the same commit, even shortened", target({ live: { commit: "aaaaaaa", subject: "", at: "" } }), "Up to date", false],
    ["an older commit", target({ live: { commit: "0000000", subject: "", at: "" } }), "Behind its branch", true],
    ["nothing yet", target({ live: null }), "Never deployed", true],
    ["a branch without a remote", target({ branch: "gone" }), "gone is not on the remote", false],
    ["an app that could not be read", target({ problem: "No answer" }), "Not known", false],
  ])("%s", (_, app, text, behind) => {
    expect(standingOf(app, branches)).toMatchObject({ text, behind });
  });
});
