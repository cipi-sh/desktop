import { describe, expect, it } from "vitest";

import { auditRow, chainStory } from "./audit";
import { bansOf, fromOf, keeperOf, locksOf, portOf, portProblem, protocolOf, quicPort, tooWide, type Firewall } from "./firewall";
import { guardOf, keyLife, MESH_RULES, meshState, publishedBy, routeOf } from "./zt";

const rule = (more = {}): never => ({ action: "allow", port: "443", proto: "tcp", from: "any", ...more }) as never;

describe("firewall", () => {
  it("reads a rule in words", () => {
    expect([portOf(rule()), portOf(rule({ port: "any", proto: "any" })), portOf(rule({ port: "any", proto: "udp" }))]).toEqual(["443/tcp", "Every port", "Every UDP port"]);
    expect([fromOf(rule()), fromOf(rule({ from: "10.0.0.0/8", interface: "wg0" }))]).toEqual(["Anywhere", "10.0.0.0/8 on wg0"]);
  });
  it("says who keeps a rule that is not one to remove here", () => {
    expect(keeperOf(rule({ removable: true }))).toBeNull();
    expect(keeperOf(rule({ protected: true }))?.label).toBe("Kept open");
    expect(keeperOf(rule({ managed_by: "zero-trust", comment: "tailnet only" }))).toEqual({ label: "Zero Trust", why: "tailnet only" });
    expect(keeperOf(rule())?.label).toBe("ufw");
  });
  it("gives one address one row, whoever banned it", () => {
    const f = {
      ufw: { installed: true, active: true },
      fail2ban: { installed: true, running: true, jails: [{ jail: "sshd", banned: ["198.51.100.1", "198.51.100.2"], bans: [{ ip: "198.51.100.1", left: 120 }, { ip: "198.51.100.2", permanent: true }] }, { jail: "recidive", banned: ["198.51.100.1"] }] },
      crowdsec: { installed: true, running: true, decisions: [{ ip: "198.51.100.1", reason: "ssh-bf", duration: "3h" }] },
    } as Firewall;
    const bans = bansOf(f);
    expect(bans.map((b) => b.ip)).toEqual(["198.51.100.1", "198.51.100.2"]);
    expect(bans[0]).toMatchObject({ reason: "ssh-bf", oneByOne: true });
    expect(bans[0]?.sources.map((s) => `${s.label}, ${s.left}`)).toEqual(["Failed SSH logins, 2m left", "Banned again and again, ", "CrowdSec, 3h left"]);
    expect(bans[1]?.sources[0]?.left).toBe("for good");
    expect(bansOf({ ufw: { installed: false, active: false } })).toEqual([]);
  });
  it("names what Zero Trust closed and how to open it again", () => {
    const locks = locksOf({ ufw: { installed: true, active: true }, zero_trust: { lock_http: true, lock_ssh: true, by: { ssh: ["tailscale"] } } });
    expect(locks).toEqual([
      { what: "HTTP and HTTPS", by: ["Cloudflare"], commands: ["sudo cipi zt unlock http"] },
      { what: "SSH", by: ["Tailscale"], commands: ["sudo cipi zt tailscale unlock ssh"] },
    ]);
  });
  it("says why a protocol cannot be turned on, but never blocks one that is on", () => {
    const old = { nginx: { version: "1.24", security: "vulnerable", floor: "1.28" }, http2: { available: true }, http3: { available: true, enabled: true, udp: "closed", held_by: ["Cloudflare"] } };
    expect(protocolOf(old, "http2").blocked).toContain("which 1.28 has");
    expect(protocolOf(old, "http3").blocked).toBeNull();
    expect(quicPort(old)).toBe("held");
    expect(protocolOf({ http2: { available: false } }, "http2").blocked).toBe("The nginx of this server cannot do it.");
    expect(protocolOf({ http2: { available: true } }, "http2").blocked).toBeNull();
  });
  it("checks a port and a network that is too wide to block", () => {
    expect(["8080", "8000:8100"].map(portProblem)).toEqual([null, null]);
    expect(["0", "9000:8000", "1:2:3", "http"].every((v) => portProblem(v) !== null)).toBe(true);
    expect(["0.0.0.0/0", "10.0.0.0/8", "2000::/3", "10.0.0.1"].map(tooWide)).toEqual([true, false, true, false]);
  });
});

describe("zero trust", () => {
  it("lists everything the tunnel serves, with who may enter", () => {
    const all = publishedBy({
      hostnames: [{ app: "shop", domains: ["shop.example.com"], access: { enabled: true, allow: ["team@example.com"], paths: ["/admin"] } }],
      gui: { domain: "panel.example.com", on_tunnel: true }, api: { domain: "api.example.com", on_tunnel: false },
      tcp: [{ hostname: "db.example.com", service: "mysql", port: 3306 }],
      ssh: { hostname: "ssh.example.com", access: { enabled: true, allow: ["none"] } },
    });
    expect(all.map((p) => [p.name, p.domains[0], p.access])).toEqual([
      ["shop", "shop.example.com", "team@example.com, on /admin"],
      ["The web panel", "panel.example.com", "Anyone"],
      ["mysql", "db.example.com", "Whoever signs in"],
      ["SSH", "ssh.example.com", "Service tokens only"],
    ]);
    expect(guardOf(null)).toBe("Anyone");
  });
  it("says how the network is, and what closing the ports would do to this app", () => {
    expect([meshState({}).word, meshState({ enabled: true }).tone, meshState({ enabled: true, connected: true, warnings: ["x"] }).tone]).toEqual(["Off", "bad", "warn"]);
    expect(routeOf({ panel: { via: "public", from: "198.51.100.9" } })).toContain("(from 198.51.100.9)");
    expect(routeOf({})).toBeNull();
    expect(keyLife({ provider: "tailscale", key_expiry: "2026-12-01T00:00:00Z", key_expires_in_days: 1 })).toBe("Expires on 2026-12-01, in 1 day");
    expect(keyLife({ provider: "tailscale", key_expiry: "2026-11-01T00:00:00Z", key_expires_in_days: -3 })).toBe("Expired on 2026-11-01");
    expect(MESH_RULES.key("short")).not.toBeNull();
  });
});

describe("audit trail", () => {
  it("shows the address handed on, and the one the API saw beside it", () => {
    expect(auditRow({ source: "api", event: "api.request", method: "POST", path: "/api/apps", status: 202, token: { name: "desktop" }, ip: "127.0.0.1", actor_ip: "198.51.100.9", seq: 4 }, 0)).toMatchObject({
      key: "a4", who: "desktop", from: "198.51.100.9", via: "127.0.0.1", kind: "Change", what: "POST /apps", result: { word: "Started" },
    });
    expect(auditRow({ status: 403, event: "auth.denied" }, 2)).toMatchObject({ key: "a2", who: "-", from: "-", via: "", result: { tone: "bad", word: "Refused" } });
    expect(auditRow({ source: "server", origin: "ssh", sudo_user: "ops", key: "laptop", action: "app create" }, 1)).toMatchObject({ who: "ops", note: "key laptop", kind: "Over SSH", what: "app create" });
  });
  it("tells a broken chain from one that could not be checked", () => {
    expect(chainStory("API", { chain: "broken", broken_at: 12 })).toMatchObject({ tone: "bad", text: expect.stringContaining("record 12") });
    expect(chainStory("Server", { chain: "unavailable", reason: "Too old." })).toEqual({ tone: "idle", text: "Server: could not be checked. Too old." });
  });
});
