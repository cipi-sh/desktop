import { describe, expect, it } from "vitest";

import { backendState, changedParts, configOf, lastCheck, parseBackends, without, type Balancer } from "./balancer";
import { dockerWord, origin, parseEnv, registryOf, RULES } from "./docker";
import { checkState, deliveryState, mailEnv, usedOf } from "./mailer";
import { assignableVersions, groupSettings, iniProblem, legacyVersions, missingVersions, type PhpList } from "./php";
import { backendProblem, domainProblem, isAddress, isNetwork, isPort } from "./rules";
import { appOf, isBucketName, isSize, originProblem, quotaOf, storageEnv } from "./storage";

describe("rules", () => {
  it("knows an address from a network", () => {
    expect(["10.0.0.1", "2001:db8::1", "::1"].every(isAddress)).toBe(true);
    expect(["10.0.0.256", "10.0.0", "web", "1:::2"].some(isAddress)).toBe(false);
    expect(["10.0.0.0/8", "2001:db8::/32", "10.0.0.1"].every(isNetwork)).toBe(true);
    expect(["10.0.0.0/33", "10.0.0.0/8/8", "10.0.0.0/"].some(isNetwork)).toBe(false);
  });
  it("checks domains, ports and backends", () => {
    expect(domainProblem("*.example.com")).toBeNull();
    expect(domainProblem("example")).toBe("example is not a domain");
    expect([isPort("443"), isPort(0), isPort("65536"), isPort("a")]).toEqual([true, false, false, false]);
    expect(["10.0.0.2:8080", "web-02", "10.0.0.2"].map(backendProblem)).toEqual([null, null, null]);
    expect(backendProblem("web:99999")).toContain("is not a host");
  });
});

describe("balancers", () => {
  const b = {
    name: "shop", mode: "http", method: "round-robin",
    backends: [{ id: 1, address: "10.0.0.1", port: 80 }, { id: 2, address: "10.0.0.2", port: 80 }],
    canary: { backend: 2, percent: 10 }, routes: [{ path: "/api", backends: [2] }, { path: "/", backends: [1, 2] }],
  } as unknown as Balancer;

  it("fills in what the server left out, and sees only real changes", () => {
    const before = configOf(b);
    expect(before.backends[0]).toMatchObject({ weight: 1, backup: false, max_conns: 0, label: "" });
    const now = configOf(b);
    expect(changedParts(now, before)).toEqual([]);
    now.backends[0]!.weight = 3;
    expect(changedParts(now, before)).toEqual(["backends"]);
  });
  it("takes a server out of everything that names it", () => {
    const left = without(configOf(b), 1);
    expect(left.backends.map((x) => x.id)).toEqual([1]);
    expect(left.canary).toBeNull();
    expect(left.routes).toEqual([{ path: "/", backends: [1] }]);
  });
  it("reads typed servers and says how each one is", () => {
    expect(parseBackends(["10.0.0.3", "web:81"], 8080).map((x) => [x.address, x.port])).toEqual([["10.0.0.3", 8080], ["web", 81]]);
    const live = (state: string, more = {}): string => backendState({ address: "a", port: 1, state, ...more } as never).word;
    expect([live("up"), live("up", { backup: true }), live("down"), backendState(undefined).word]).toEqual(["Serving", "Ready, as a spare", "Out, its check fails", "Not applied yet"]);
    expect(lastCheck(undefined)).toBe("-");
  });
});

describe("docker", () => {
  it("reads variables, and stops at a line that is not one", () => {
    expect(parseEnv("# note\nA=1\n\n B_2 = x=y ")).toEqual({ env: { A: "1", B_2: " x=y" }, problem: null });
    expect(parseEnv("A=1\nnope").problem).toBe('"nope" is not NAME=value');
    expect(parseEnv(Array.from({ length: 41 }, (_, i) => `V${i}=1`).join("\n")).problem).toBe("40 variables at most");
  });
  it("knows the registry of an image", () => {
    expect(["ghcr.io/a/b:1", "localhost/x", "postgres:17", "library/redis"].map(registryOf)).toEqual(["ghcr.io", "localhost", null, null]);
  });
  it("says where a service comes from", () => {
    expect(origin({ kind: "project", source: { type: "git", url: "git@github.com:example-org/x.git", branch: "main" } } as never)).toBe("github.com:example-org/x, main");
    expect(origin({ kind: "project" } as never)).toBe("A compose file");
    expect(dockerWord("exited")).toBe("Stopped");
  });
  it("refuses what the server would", () => {
    expect(["../etc", "/abs", "-x"].some((v) => RULES.path.test(v))).toBe(false);
    expect(RULES.path.test("docker/compose.yml")).toBe(true);
    expect(["ghcr.io/acme/worker:1.4", "postgres"].every((v) => RULES.image.test(v))).toBe(true);
    expect(["Upper/case", "a//b", "a b"].some((v) => RULES.image.test(v))).toBe(false);
  });
});

describe("php", () => {
  const php = { default: "8.5", installable: ["8.5", "8.4", "8.3"], versions: ["7.4", "8.4", "8.5"].map((version) => ({ version, status: "running", apps: 0 })) } satisfies PhpList;
  it("offers no app a version that is only kept for old ones", () => {
    expect([legacyVersions(php), assignableVersions(php), missingVersions(php)]).toEqual([["7.4"], ["8.4", "8.5"], ["8.3"]]);
    expect(legacyVersions({ ...php, installable: [] })).toEqual([]);
  });
  it("checks a value by its kind", () => {
    const at = (type: string, value: string): boolean => iniProblem({ type }, value) === null;
    expect([at("size", "64M"), at("size", "-1"), at("size", "64MB"), at("flag", "On"), at("flag", "maybe"), at("tz", "Europe/Rome"), at("int", "1.5")]).toEqual([true, true, false, true, false, true, false]);
  });
  it("groups settings and leaves empty groups out", () => {
    const one = (key: string): never => ({ key, type: "int", description: "", value: null, source: "cipi", set: false }) as never;
    expect(groupSettings([one("opcache.enable"), one("memory_limit"), one("upload_max_filesize")]).map((g) => [g.title, g.settings.map((s) => s.key)])).toEqual([
      ["Limits and time", ["upload_max_filesize", "memory_limit"]],
      ["OPcache", ["opcache.enable"]],
    ]);
  });
});

describe("mailer and storage", () => {
  it("says how mail went, and how close a limit is", () => {
    expect([deliveryState("sent").word, deliveryState("deferred").word, deliveryState("bounced").tone, checkState("fail").tone]).toEqual(["Delivered", "To be tried again", "bad", "bad"]);
    expect([usedOf(50, 200), usedOf(50, 0)]).toEqual([25, null]);
    expect(mailEnv("mail.example.com", 587, "app@example.com", "x")).toContain("MAIL_FROM_ADDRESS=app@example.com");
  });
  it("writes a quota as the server takes it", () => {
    expect([quotaOf(50 * 1024 ** 3), quotaOf(1024 ** 4), quotaOf(1536 * 1024 ** 2), quotaOf(0)]).toEqual(["50G", "1T", "1536M", ""]);
    expect([isSize("50G"), isSize("0G"), isSize("50")]).toEqual([true, false, false]);
  });
  it("checks names and sites, and finds the app of a key", () => {
    expect([isBucketName("media"), isBucketName("a..b"), isBucketName("Up")]).toEqual([true, false, false]);
    expect([originProblem("https://app.example.com"), originProblem("*")]).toEqual([null, null]);
    expect(originProblem("app.example.com")).toContain("https://");
    expect([appOf({ name: "app-shop" } as never), appOf({ name: "partner" } as never)]).toEqual(["shop", null]);
  });
  it("gives an app the address from outside when there is one", () => {
    expect(storageEnv({ s3_endpoint: "127.0.0.1:3900" } as never)).toContain("AWS_ENDPOINT=http://127.0.0.1:3900");
    expect(storageEnv({ endpoint: "s3.example.com" } as never, "media")).toContain("AWS_ENDPOINT=https://s3.example.com");
  });
});
