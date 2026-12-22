import { describe, expect, it } from "vitest";

import { BACKUP_RULES, coverage, DESTINATION_RULES, formOf, formProblem, freeName, installKey, keepsOf, profileBody, profileState, providerOf, scheduleOf, takesOf, whereIs, type Backups, type Profile } from "./backups";
import { instanceKind, policiesOf, portName, usesOf } from "./cloud";
import { moves, sshHost, transferSummary, verdict } from "./transfer";

const P: Profile = { name: "nightly", enabled: true, scope: "all", apps: ["*"], databases: ["*"], cron: "0 2 * * *", interval_seconds: 86_400, destinations: ["s3"], retention: { days: 14 }, encrypt: true, last: { status: "ok", epoch: 1 } };

describe("backup profiles", () => {
  it("says what one takes, when and for how long", () => {
    expect(takesOf(P)).toBe("Files of every app, every database");
    expect(takesOf({ ...P, scope: "all", apps: ["shop"], databases: ["a", "b"], buckets: ["media"] })).toBe("Files of shop, the databases a, b, the bucket media");
    expect(takesOf({ ...P, scope: "storage" })).toBe("Every bucket");
    expect([scheduleOf(P), scheduleOf({ ...P, interval_seconds: 3600 }), scheduleOf({ ...P, interval_seconds: 604_800 }), scheduleOf({ ...P, interval_seconds: 0, cron: "5 4 1 * *" })]).toEqual(["Every day at 02:00", "Every hour", "Every 7 days at 02:00", "5 4 1 * *"]);
    expect([keepsOf(P), keepsOf({ ...P, retention: { keep: 48, weeks: 1 } }), keepsOf({ ...P, retention: {} })]).toEqual(["14 days", "Last 48 runs, 1 week", "Everything"]);
  });
  it("puts what matters first in its state", () => {
    const at = (more: Partial<Profile>): string => profileState({ ...P, ...more }).word;
    expect([at({}), at({ running: true, last: { status: "error" } }), at({ enabled: false, overdue: true }), at({ overdue: true }), at({ last: { status: "error" } }), at({ last: null })]).toEqual(["Fine", "Running", "Off", "Overdue", "Failed", "No run yet"]);
  });
  it("lists what nobody keeps first, and a profile that is off last", () => {
    const db = { engine: "mariadb", name: "journal" };
    const b: Backups = {
      configured: true, apps: ["shop"], databases: [db], uncovered: { databases: [db] },
      profiles: [{ ...P, name: "old", enabled: false, covers: { apps: ["shop"], databases: [db] } }, { ...P, covers: { apps: ["shop"] } }],
    };
    expect(coverage(b).map((r) => [r.name, r.kind, r.bare, r.by.map((x) => x.name)])).toEqual([["journal", "MariaDB", true, ["old"]], ["shop", "Files", false, ["nightly", "old"]]]);
  });
  it("sends an edited profile without what an older Cipi does not know", () => {
    const form = formOf(P, []);
    expect(form.every).toBe("1d");
    expect(profileBody(form, P)).toEqual({ scope: "all", apps: ["*"], databases: ["*"], exclude_databases: [], exclude_tables: [], every: "1d", destinations: ["s3"], keep: 0, keep_days: 14, keep_weeks: 0, encrypt: true });
    expect(profileBody({ ...form, scope: "db" }, null)).toMatchObject({ name: "nightly", scope: "db" });
    expect(profileBody({ ...form, scope: "db" }, null)).not.toHaveProperty("apps");
    expect(profileBody({ ...form, buckets: [] }, { ...P, buckets: ["media"] })).toMatchObject({ buckets: [] });
  });
  it("says why a profile cannot be saved", () => {
    const form = { ...formOf(null, [{ name: "local", type: "local" }]), name: "weekly" };
    expect(formProblem(form, [])).toBeNull();
    expect(formProblem(form, ["weekly"])).toContain("with this name");
    expect(formProblem({ ...form, name: "" }, [])).toBe("Give it a name");
    expect(formProblem({ ...form, days: "0" }, [])).toContain("grows without end");
    expect(formProblem({ ...form, destinations: [] }, [])).toBe("Choose where it goes");
    expect(formProblem({ ...form, every: "cron", cron: "daily" }, [])).toContain("Five fields");
  });
  it("keeps a path inside the app", () => {
    expect(["storage/app/uploads", "*.mp4", "shop:node_modules"].map(BACKUP_RULES.path)).toEqual([null, null, null]);
    expect(["/etc", "../x", "a/../b", "*", "shop:"].every((v) => BACKUP_RULES.path(v) !== null)).toBe(true);
  });
});

describe("backup destinations", () => {
  it("says where each one is and which service it is", () => {
    expect(whereIs({ name: "b", type: "sftp", host: "h", user: "u", port: 23, path: "cipi" })).toBe("u@h:23, cipi");
    expect(whereIs({ name: "s", type: "s3", bucket: "x", endpoint: "https://s3.example.net" })).toBe("x at s3.example.net");
    expect(whereIs({ name: "s", type: "s3", bucket: "x", region: "eu-west-1" })).toBe("x in eu-west-1");
    expect([providerOf(""), providerOf("https://abc.r2.cloudflarestorage.com"), providerOf("https://minio.example.com")]).toEqual(["aws", "r2", "other"]);
  });
  it("tells how to let the server in, and never lets a key end the quotes", () => {
    expect(installKey({ name: "box", type: "sftp", host: "u1.your-storagebox.de", user: "u1", port: 23 }, "ssh-ed25519 A")).toBe("ssh-copy-id -p 23 -s -f -i cipi-backup-box.pub u1@u1.your-storagebox.de");
    expect(installKey({ name: "x", type: "sftp", host: "nas" }, "ssh-ed25519 A'; rm -rf ~ #'")).toContain("echo 'ssh-ed25519 A; rm -rf ~ #' >>");
  });
  it("checks an endpoint and finds a free name", () => {
    expect(DESTINATION_RULES.endpoint("https://ACCOUNT-ID.r2.cloudflarestorage.com")).toBe("Put your account ID in it");
    expect(DESTINATION_RULES.path("../x")).not.toBeNull();
    expect([freeName("s3", ["s3"]), freeName("sftp", [])]).toEqual(["offsite", "sftp"]);
  });
});

describe("transfer", () => {
  it("starts only on a target that accepts this server and can take it", () => {
    expect(verdict({ ok: true, auto_passphrase: true }, true)).toMatchObject({ tone: "ok", ready: true });
    expect(verdict({ ok: true }, true)).toMatchObject({ ready: false, text: expect.stringContaining("too old") });
    for (const reason of ["not-trusted", "unreachable", "host-key-changed", "no-cipi", "no-key", "news"]) expect(verdict({ ok: false, reason }, false).ready).toBe(false);
    expect(verdict({ reason: "news", message: "Something else" }, false).text).toBe("Something else");
  });
  it("finds the SSH address of a server and leaves Node apps out", () => {
    expect([sshHost({ ip: "203.0.113.9", url: "https://x" }), sshHost({ ip: null, url: "https://web.example.com:8443" }), sshHost({ ip: null, url: "?" })]).toEqual(["203.0.113.9", "web.example.com", ""]);
    expect([moves({ app: "a", node: true, framework: "astro" }), moves({ app: "b", node: true, framework: "laravel-rust" }), moves({ app: "c", engine: "mariadb" })]).toEqual([false, true, true]);
  });
  it("says before it starts what is replaced there", () => {
    expect(transferSummary(["shop"], false, true, true, "web-02")).toBe("shop to web-02, with databases and uploaded files. Apps that are already there are updated, and their databases and uploaded files there are replaced. The others are created. Nothing is removed or stopped on this server.");
    expect(transferSummary(["a", "b"], true, false, false, "web-02")).toContain("Every app of this server (2) to web-02, without databases or uploaded files. Apps that are already there are updated.");
  });
});

describe("cloud", () => {
  it("lists what an app has, on or only kept", () => {
    expect(usesOf({ app: "shop", mail: "shop.example.com", mail_attached: true, cache: "c", cache_attached: false, queues: ["a", "b"] })).toEqual([
      { what: "Mail", where: "shop.example.com", off: false },
      { what: "Cache", where: "c", off: true },
      { what: "Queues", where: "a, b", off: false },
    ]);
    expect(usesOf({ app: "x", queues: [] })).toEqual([]);
  });
  it("names the documents, and leaves out those an older Cipi does not have", () => {
    const docs = policiesOf({ boundary_policy: { a: 1 }, server_policy: { b: 1 }, server_policy_name: 1 }, { suggested_role: "my-role" });
    expect(docs.map((d) => d.name)).toEqual(["cipi-app-boundary", "my-role"]);
    expect(docs[0]?.json).toBe('{\n  "a": 1\n}');
  });
  it("names engines and ports", () => {
    expect(instanceKind({ id: "x", kind: "cache", engine: "valkey", version: "8.0", class: "cache.t4g.micro" })).toBe("ElastiCache, Valkey 8.0, cache.t4g.micro");
    expect([portName(3306), portName("9000")]).toEqual(["3306 (MariaDB or MySQL)", "9000"]);
  });
});
