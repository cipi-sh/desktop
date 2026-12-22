import { describe, expect, it } from "vitest";

import { channelEvents, channelProblem, channelTarget, channelType, channelValues, isStored, type Channel, type ChannelField } from "./channels";
import { answering, markersOf, trouble } from "./metrics";
import { checkLabel, newer, newestOf, problemsOf, readChecks, readHealth, readStatus, serviceTone } from "./status";

const STATUS = {
  system: { hostname: "web-01", os: "Ubuntu", cipi: "6.1.0", ip: "203.0.113.10", ipv6: "none", uptime: "up 3 days" },
  resources: { cpu: { usage_percent: "12.5" }, memory: { usage_percent: 98, used_mb: 7900, total_mb: 8000 }, disk: { usage_percent: 85, used: "61G", total: "76G" } },
  apps: 4,
  services: { nginx: "running", mysql: "failed", postgresql: "not_installed" },
  php: [{ version: "8.5", pools: 3, status: "running" }],
};

describe("status", () => {
  it("reads what a server says, numbers written as text included", () => {
    expect(readStatus(STATUS)).toMatchObject({ hostname: "web-01", ipv6: null, uptime: "3 days", cpu: 12.5, apps: 4, disk: { percent: 85, used: "61G" }, php: [{ version: "8.5", pools: 3 }] });
  });
  it("stands a reply of another shape", () => {
    for (const odd of [null, "no", [], { services: [], php: {} }]) expect(readStatus(odd)).toMatchObject({ hostname: "", cpu: null, services: [], php: [] });
  });
  it("does not call what is not installed a problem", () => {
    expect(["running", "not_installed", "restarting", "failed"].map(serviceTone)).toEqual(["ok", "idle", "warn", "bad"]);
  });
  it("puts what is broken before what fills up, each with its page", () => {
    const found = problemsOf(readStatus(STATUS), readChecks({ checks: [{ check: "ssl", state: "warn" }] }).checks, readHealth([{ app: "blog", state: "fail", failcount: 2 }]));
    expect(found.map((p) => [p.tone, p.text, p.page])).toEqual([
      ["bad", "mysql is failed", "services"],
      ["bad", "blog fails its health check (2 times in a row)", "monitoring?tab=checks"],
      ["bad", "Memory 98% full", "monitoring"],
      ["warn", "Certificates: warning", "monitoring?tab=checks"],
      ["warn", "Disk 85% full", "monitoring?tab=disk"],
    ]);
  });
  it("says a full disk once, when its check says it already", () => {
    expect(problemsOf(readStatus(STATUS), readChecks({ checks: [{ check: "disk", state: "crit" }] }).checks).filter((p) => p.text.startsWith("Disk"))).toEqual([{ tone: "bad", text: "Disk space: critical", page: "monitoring?tab=disk" }]);
  });
  it("reads checks: off, limits in words, and one it does not know", () => {
    const { reminder, checks } = readChecks({ reminder_minutes: 240, checks: [{ check: "disk", state: "ok", config: { enabled: true, warn: 80, crit: 90 } }, { check: "load", state: "warn", config: { enabled: "false" } }, { check: "gpu_heat", config: { degrees: 90 } }] });
    expect(reminder).toBe(240);
    expect(checks.map((c) => [c.label, c.word, c.thresholds])).toEqual([["Disk space", "OK", "warns at 80%, critical at 90%"], ["Load", "Off", ""], ["Gpu heat", "Not run yet", "degrees 90"]]);
    expect(checkLabel("app_disk")).toBe("Disk space of the apps");
  });
  it("tells a health check that recovered from one that never ran", () => {
    expect(readHealth([{ state: "ok" }, { state: "ok", failcount: 1 }, { state: "fail" }, {}]).map((h) => h.word)).toEqual(["Answers", "Answered, after a failure", "Fails", "Not run yet"]);
  });
  it("compares versions by number", () => {
    expect(newer("6.10.0", "6.9.3")).toBeGreaterThan(0);
    expect(newer("v6.1", "6.1.0")).toBe(0);
    expect(newestOf(["", "6.0.3", "6.10.0", "6.9.0"])).toBe("6.10.0");
  });
});

describe("metrics", () => {
  it("says why the numbers cannot be trusted", () => {
    expect(trouble({ sqlite: false } as never, 0)?.act).toBe("install");
    expect(trouble({ enabled: false } as never, 0)?.act).toBe("enable");
    expect(trouble({ enabled: true, last_run: 1000 } as never, 2200)?.text).toContain("for 20 minutes");
    expect(trouble({ enabled: true, last_run: 1000 } as never, 1100)).toBeNull();
  });
  it("says how an app answered", () => {
    const at = (values: Record<string, number | null>): string => answering({ app: "a", health: {}, values }).word;
    expect([at({ http_ok: 1, http_ms: 120 }), at({ http_ok: 0, http_code: 502 }), at({})]).toEqual(["120 ms", "Down, HTTP 502", "No answer yet"]);
    expect(answering({ app: "a", suspended: true }).word).toBe("Suspended");
    expect(answering({ app: "a" }).word).toBe("Not checked");
  });
  it("marks deploys and incidents apart", () => {
    expect(markersOf([{ ts: 1, status: "ok", source: "deploy", summary: "shop deployed" }, { ts: 2, status: "crit", source: "deploy", summary: "disk — 95%" }] as never)).toEqual([{ t: 1, kind: "deploy", label: "Shop deployed" }, { t: 2, kind: "crit", label: "Disk: 95%" }]);
  });
});

describe("channels", () => {
  const slack = { id: "ops", type: "slack", url: "https://hooks.slack.com/services/…", events: ["deploy", "deploy", 3] } as unknown as Channel;
  const field = (type: string, name: string): ChannelField => channelType(type)?.fields.find((f) => f.name === name) as ChannelField;

  it("says where one sends, without its secrets", () => {
    expect(channelTarget({ id: "m", type: "smtp", to: ["ops@example.com"], host: "smtp.example.com", port: 587 })).toBe("ops@example.com through smtp.example.com:587");
    expect(channelTarget({ id: "p", type: "pushover", user: "u1234567890" })).toBe("User u12345…");
    expect(channelTarget({ id: "w", type: "webhook", url: "https://hooks.example.com/x", secret_set: true })).toBe("https://hooks.example.com/x, signed");
  });
  it("starts the form without what is secret, and says it is kept", () => {
    const url = field("slack", "url");
    expect(url.type).toBe("password");
    expect(channelValues("slack", slack).url).toBe("");
    expect(isStored(slack, url)).toBe(true);
    expect(isStored(null, url)).toBe(false);
    expect(channelProblem("slack", url, "", true)).toBeNull();
    expect(channelProblem("slack", url, "", false)).toBe(`${url.label} is needed`);
    expect(channelProblem("slack", url, "http://hooks.slack.com/x", false)).toBe("It starts with https://");
  });
  it("reads the events it takes, null for all", () => {
    expect([channelEvents(slack), channelEvents({ ...slack, events: ["all"] }), channelEvents(null)]).toEqual([["deploy"], null, null]);
  });
  it("checks a chat, a port and an address", () => {
    expect(channelProblem("telegram", field("telegram", "chat_id"), "-1001234", false)).toBeNull();
    expect(channelProblem("telegram", field("telegram", "chat_id"), "@ops", false)).not.toBeNull();
    expect(channelProblem("smtp", field("smtp", "port"), "70000", false)).toBe("From 1 to 65535");
  });
});
