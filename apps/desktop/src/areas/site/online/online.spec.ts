import { describe, expect, it } from "vitest";

import type { Summary } from "@/areas/git/api";
import type { Standing } from "@/areas/git/lib/standing";
import type { Target } from "@/areas/git/lib/targets";
import type { MaskRule, MaskSuggestions } from "@/areas/vault/db/api";

import { copyOptions, ruleKey, tableKey, type Bring } from "./bring";
import { nextOf, stopsOf } from "./journey";
import { databaseIn, differences } from "./settings";

const summary = (more: Partial<Summary> = {}): Summary => ({
  branch: "main", head: "a1", upstream: "origin/main", ahead: 0, behind: 0, changes: 0, more: false, conflicts: 0, operation: null, unpublished: 0, last: null,
  remotes: [{ name: "origin", url: "git@github.com:acme/shop.git", normalized: "github.com/acme/shop" }], ...more,
});
const target = (more: Partial<Target> = {}): Target => ({
  server: { id: "1", name: "web-01", production: true }, app: "shop", env: "production", branch: "main", domain: "shop.example.com", previewOf: null,
  live: { commit: "a1", subject: "First", at: "2026-11-01T10:00:00Z" }, problem: null, ...more,
});
const standing = (behind: boolean): Standing => ({ square: "", text: "", behind });

describe("how far a site is from being online", () => {
  it.each([
    [{ changes: 3 }, "commit"],
    [{ changes: 1, conflicts: 1 }, "conflict"],
    [{ upstream: null, unpublished: 4 }, "publish"],
    [{ ahead: 2, behind: 1 }, "pull"],
    [{ ahead: 2 }, "push"],
    [{ branch: "feature" }, "branch"],
  ] as const)("%o: %s comes first", (state, wanted) => {
    expect(nextOf(summary(state), target(), standing(true)).do).toBe(wanted);
  });

  it("deploys once everything is on the remote, and stops when it is online", () => {
    expect(nextOf(summary(), target(), standing(true)).do).toBe("deploy");
    expect(nextOf(summary(), target(), standing(false)).do).toBe("nothing");
  });

  it("says where each stop is", () => {
    const at = (s: Summary, t: Target | null, behind = false) => stopsOf(s, t, standing(behind)).map((stop) => stop.state);
    expect(at(summary(), target())).toEqual(["ok", "ok", "ok"]);
    expect(at(summary({ ahead: 1 }), target(), true)).toEqual(["ok", "behind", "behind"]);
    expect(at(summary({ changes: 1 }), null)).toEqual(["behind", "ok", "unknown"]);
    expect(at(summary(), target({ problem: "No answer" }), true)[2]).toBe("unknown");
    expect(stopsOf(summary({ ahead: 1 }), target(), standing(true))[1]).toMatchObject({ name: "On GitHub", text: "1 commit to push" });
  });
});

describe("the settings here and online", () => {
  it("names what is missing, and leaves out what belongs to one computer", () => {
    expect(differences("A=1\nSTRIPE_KEY=x\nEMPTY=\nSAIL_XDEBUG_MODE=off\nVITE_X=1", "A=2\nSENTRY_DSN=y")).toEqual({ missingOnline: ["STRIPE_KEY"], missingHere: ["SENTRY_DSN"] });
  });

  it("finds the database, however it is written", () => {
    expect(databaseIn("DB_CONNECTION=pgsql\nDB_HOST=localhost\nDB_DATABASE=shop\nDB_USERNAME=u\nDB_PASSWORD='p w'")).toEqual({ engine: "pgsql", host: "127.0.0.1", port: 5432, user: "u", password: "p w", name: "shop" });
    expect(databaseIn('DATABASE_URL="mysql://u:p%40x@10.0.0.4:3307/shop?serverVersion=8"')).toEqual({ engine: "mysql", host: "10.0.0.4", port: 3307, user: "u", password: "p@x", name: "shop" });
    expect(databaseIn("DB_NAME=blog\nDB_USER=u\nDB_PASSWORD=p\nDB_HOST=db.local:3308")).toMatchObject({ engine: null, host: "db.local", port: 3308, name: "blog" });
    expect(databaseIn("DB_CONNECTION=sqlite")).toBeNull();
  });
});

describe("what is asked of the server for a copy", () => {
  const rule = (table: string, column: string, mask: MaskRule["mask"]): MaskRule => ({ schema: "", table, column, mask });
  const suggested: MaskSuggestions = {
    suggestions: [{ rule: rule("users", "email", "email"), confidence: "sure" }, { rule: rule("users", "bio", "text"), confidence: "maybe" }, { rule: rule("sessions", "ip", "ip"), confidence: "sure" }],
    skip: [{ schema: "", table: "sessions", reason: "" }], blocked: [], tables: [{ schema: "", name: "users", rows: 1 }, { schema: "", name: "sessions", rows: 1 }],
  };
  const form = (more: Partial<Bring["form"]> = {}): Bring["form"] => ({
    privacy: "anonymous", place: "", database: "shop", backup: true, masks: { [ruleKey(rule("users", "email", "email"))]: "token" },
    rules: { [ruleKey(rule("users", "email", "email"))]: true, [ruleKey(rule("sessions", "ip", "ip"))]: true }, empty: { [tableKey("", "sessions")]: true }, ...more,
  });

  it("changes what is ticked, the way it was chosen, and not in tables that come empty", () => {
    const options = copyOptions(form(), suggested);
    expect(options.masks).toEqual([rule("users", "email", "token")]);
    expect(options.skip_data).toEqual([{ schema: "", name: "sessions" }]);
  });

  it("changes nothing when it comes as it is", () => {
    expect(copyOptions(form({ privacy: "as_is" }), suggested).masks).toEqual([]);
  });
});
