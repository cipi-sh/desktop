import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Outcome } from "@/areas/vault/db/api";
import type { InsightsAcross } from "@/ipc/types";

import type { Fault, Taken } from "./api";
import { forgetOf, forSqlite, laravelBatches, laravelFailed, laravelLines, laravelSql, messageOf, momentOf, retryOf, symfonyFailed, symfonyLines, symfonySql, told, whyOf, wordpressFailed, workerOf, workersOf, type Queue } from "./lib/queue";
import { hitRate, hosts, missed, slowQueries, slowRoutes } from "./lib/rank";
import { laravelTurns, runnerOf, symfonyTurns, wordpressTurns } from "./lib/schedule";
import { askAbout, hiddenFaults, hideFault, isHidden, shortName, until } from "./lib/words";

const outcome = (columns: string[], ...rows: (string | null)[][]): Outcome => ({
  sql: "",
  sets: [{ columns: columns.map((name) => ({ name, type_name: "", kind: "text" as const })), rows, more: false }],
  done: { affected: null, last_id: null, notes: [], stopped: false },
  error: null,
  took_ms: 1,
});
const taken = (site: string, name: string): Taken => ({ name, site, kind: "site", processes: 1, cpu: 0, memory: 0, since: 0 });

describe("the queue of Laravel", () => {
  it("is counted in one question, at a time that is given", () => {
    const [lines] = laravelSql("shop_", "jobs", 1_798_888_647_900);
    expect(lines).toContain("from shop_jobs group by queue");
    expect(lines).toContain("available_at <= 1798888647 ");
    expect(laravelSql("a'; drop", "jobs", 0)[0]).toContain("from adropjobs");
  });
  it("reads its rows", () => {
    expect(laravelLines(outcome(["queue", "waiting", "running", "later", "oldest"], ["default", "2", "0", "1", "1798887926"], ["payments", "0", "1", "0", null]))).toEqual([
      { name: "default", waiting: 2, running: 0, later: 1, oldest: 1_798_887_926_000 },
      { name: "payments", waiting: 0, running: 1, later: 0, oldest: null },
    ]);
  });
  it("says what failed and why", () => {
    const [f] = laravelFailed(
      outcome(
        ["id", "uuid", "queue", "payload", "exception", "failed_at"],
        ["1", "1766dae5-31cb", "payments", '{"uuid":"1766dae5-31cb","displayName":"App\\\\Jobs\\\\ChargeCard","job":"Illu', "RuntimeException: The bank refused order 3 in /srv/bench/app/Jobs/ChargeCard.php:17\nStack trace:\n#0 x", "2027-01-02 11:17:28"],
      ),
    );
    expect(f).toMatchObject({ id: "1766dae5-31cb", what: "App\\Jobs\\ChargeCard", why: "RuntimeException: The bank refused order 3", at: Date.UTC(2027, 0, 2, 11, 17, 28) });
    expect(whyOf("")).toBe("");
  });
  it("tells how far a batch is", () => {
    const columns = ["id", "name", "total_jobs", "pending_jobs", "failed_jobs", "cancelled_at", "created_at", "finished_at"];
    expect(laravelBatches(outcome(columns, ["a", "Import", "10", "4", "0", null, "1798887926", null], ["b", "", "1", "0", "0", null, "1798887926", "1798887930"])).map((b) => [b.name, b.state])).toEqual([["Import", "running"], ["b", "done"]]);
  });
});

describe("the messages of Symfony", () => {
  // As PHP wrote it, cut where the question cuts it.
  const body = String.raw`O:36:\"Symfony\\Component\\Messenger\\Envelope\":2:{s:44:\"\0Symfony\\Component\\Messenger\\Envelope\0stamps\";a:7:{s:51:\"Symfony\\Component\\Messenger\\Stamp\\ErrorDetailsStamp\";a:1:{i:0;O:51:\"Symfony\\Component\\Messenger\\Stamp\\ErrorDetailsStamp\":4:{s:67:\"\0Symfony\\Component\\Messenger\\Stamp\\ErrorDetailsStamp\0exceptionClass\";s:15:\"DomainException\";s:69:\"\0Symfony\\Component\\Messenger\\Stamp\\ErrorDetailsStamp\0exceptionMessage\";s:22:\"No address for order 7\";s:72:\"\0Symfony\\Component\\ErrorHandler\\Exception\\FlattenException\0traceAsString\";s:94:\"#0 /srv/pages/vendor/x.php(211): App\\MessageHandler\\SendInvoiceHandler->__invoke(Object(A))
#1 {main}\";}}}`;
  const tail = String.raw`s:45:\"\0Symfony\\Component\\Messenger\\Envelope\0message\";O:23:\"App\\Message\\SendInvoice\":1:{s:5:\"order\";i:7;}}`;

  const from = (word: string, length: number): string => body.slice(body.indexOf(word), body.indexOf(word) + length);
  const row = { thrown: from("exceptionClass", 400), why: from("exceptionMessage", 1000), trace: from("traceAsString", 4000), tail, headers: "[]" };

  it("are read from what PHP keeps", () => {
    expect(messageOf(row)).toEqual({
      what: "App\\Message\\SendInvoice",
      why: "DomainException: No address for order 7",
      text: "#0 /srv/pages/vendor/x.php(211): App\\MessageHandler\\SendInvoiceHandler->__invoke(Object(A))\n#1 {main}",
    });
    expect(messageOf({ ...row, tail: "{}", headers: '{"type":"App\\\\Message\\\\Ping"}' }).what).toBe("App\\Message\\Ping");
    expect(messageOf({ thrown: "?", why: "?", trace: "?", tail: "?", headers: "[]" })).toEqual({ what: "A message", why: "", text: "" });
  });
  it("those that failed have a queue of their own, which is not one to wait in", () => {
    const rows = outcome(["queue", "waiting", "running", "later", "oldest"], ["default", "1", "0", "0", "2027-01-02 11:17:35"], ["failed", "4", "0", "0", null]);
    expect(symfonyLines(rows)).toEqual([{ name: "default", waiting: 1, running: 0, later: 0, oldest: Date.UTC(2027, 0, 2, 11, 17, 35) }]);
    expect(symfonyFailed(outcome(["id", "thrown", "why", "trace", "trace1", "tail", "headers", "created_at"], ["9", row.thrown, row.why, row.trace.slice(0, 50), row.trace.slice(50), tail, "[]", "2027-01-02 11:17:35"]))[0]).toMatchObject({
      id: "9",
      what: "App\\Message\\SendInvoice",
      why: "DomainException: No address for order 7",
      text: expect.stringContaining("#1 {main}"),
    });
  });
  it("are asked in the words of the database", () => {
    const [, failed] = symfonySql("messenger_messages", 0);
    expect(failed).toContain("greatest(length(body)");
    expect(failed).toContain("substr(body, position('exceptionMessage' in body) + 0, 1000) as why");
    expect(forSqlite(failed!)).toContain("max(length(body)");
    expect(forSqlite(failed!)).toContain("substr(body, instr(body, 'traceAsString') + 3000, 1000) as trace3");
  });
});

it("WordPress says why in the log of the action", () => {
  expect(wordpressFailed(outcome(["id", "hook", "last_attempt_gmt", "why"], ["12", "woo_sync", "0000-00-00 00:00:00", "action failed: no key"]))).toEqual([{ id: "12", queue: "", what: "woo_sync", why: "action failed: no key", text: "action failed: no key", at: null }]);
});

it("the settings say where a queue is", () => {
  expect(told("laravel", { ".env": "QUEUE_CONNECTION=redis\nREDIS_PREFIX=shop_" })).toMatchObject({ store: "redis", prefix: "shop_" });
  expect(told("laravel", { ".env": "QUEUE_CONNECTION=sync" }).note).toContain("at once");
  expect(told("laravel", { ".env": "" })).toMatchObject({ store: "database", table: "jobs", note: "" });
  expect(told("symfony", { ".env": 'MESSENGER_TRANSPORT_DSN="doctrine://default?auto_setup=0&table_name=mine"' })).toMatchObject({ store: "doctrine", table: "mine" });
  expect(told("symfony", { ".env": "" }).note).toContain("no messenger");
  expect(told("wordpress", { "wp-config.php": "$table_prefix = 'shop_';" }).prefix).toBe("shop_");
});

it("a moment without a zone is of Greenwich", () => {
  expect(momentOf("2027-01-02 11:17:35")).toBe(momentOf("2027-01-02 12:17:35+01:00"));
  expect(momentOf("")).toBeNull();
});

it("each is done again, or forgotten, in the words of its framework", () => {
  expect(retryOf("laravel", null)).toEqual(["php", "artisan", "queue:retry", "all"]);
  expect(retryOf("symfony", "9")).toEqual(["php", "bin/console", "messenger:failed:retry", "9", "--force", "--no-interaction"]);
  expect(retryOf("wordpress", "12; evil")[2]).toContain("process_action( NaN,");
  expect(forgetOf("laravel", "a-b")).toEqual(["php", "artisan", "queue:forget", "a-b"]);
  expect(forgetOf("laravel", null)).toEqual(["php", "artisan", "queue:flush"]);
  const line = { waiting: 1, running: 0, later: 0, oldest: null };
  expect(workerOf({ app: "laravel", lines: [{ ...line, name: "default" }] } as unknown as Queue)).toBe("php artisan queue:work --tries=1");
  expect(workerOf({ app: "laravel", lines: [{ ...line, name: "payments" }, { ...line, name: "a; evil" }] } as unknown as Queue)).toBe("php artisan queue:work --tries=1 --queue=default,payments");
  expect(workersOf("shop", [taken("shop", "artisan queue:work"), taken("blog", "artisan horizon"), taken("shop", "vite")])).toHaveLength(1);
});

describe("the schedule", () => {
  it("of Laravel, as it says it in JSON", () => {
    const turns = laravelTurns(
      'Warning: x\n[{"expression":"0 * * * *","command":"php artisan inspire","description":"Say something nice","next_due_date":"2027-01-02 12:00:00 +00:00","timezone":"UTC","repeat_seconds":null},{"expression":"*\\/5 * * * *","command":"tick","description":"tick","next_due_date":"2027-01-02 11:20:00 +00:00","repeat_seconds":10}]',
    );
    expect(turns[0]).toMatchObject({ what: "php artisan inspire", about: "Say something nice", next: Date.UTC(2027, 0, 2, 12), run: ["php", "artisan", "inspire"] });
    expect(turns[1]).toMatchObject({ about: "", when: "Every 10 seconds", run: null });
  });
  it("of the versions of Laravel that only draw it", () => {
    const turns = laravelTurns("\n  0   *  * * *  php artisan inspire ......... Next Due: 42 minutes from now\n  */5 * * * * tick .. Next Due: 2 minutes from now\n");
    expect(turns.map((t) => [t.written, t.what])).toEqual([["0 * * * *", "php artisan inspire"], ["*/5 * * * *", "tick"]]);
  });
  it("of Symfony, from its table", () => {
    const turns = symfonyTurns(
      [
        "default",
        " ------------- ------------------------------------ ----------------------------------- ",
        "  Trigger       Provider                             Next Run                           ",
        " ------------- ------------------------------------ ----------------------------------- ",
        "  every 1 day   App\\Message\\SendDailySalesReports   Sun, 03 Jan 2027 10:00:00 +0000    ",
        " ------------- ------------------------------------ ----------------------------------- ",
      ].join("\n"),
    );
    expect(turns).toMatchObject([{ what: "App\\Message\\SendDailySalesReports", written: "every 1 day", next: Date.UTC(2027, 0, 3, 10) }]);
  });
  it("of WordPress", () => {
    expect(wordpressTurns('[{"hook":"wp_version_check","next_run_gmt":"2027-01-02 12:00:00","recurrence":"12 hours"},{"hook":"once","next_run_gmt":"2027-01-02 12:00:00","recurrence":"Non-repeating"}]').map((t) => t.when)).toEqual(["Every 12 hours", "Once"]);
  });
  it("needs somebody to start it", () => {
    expect(runnerOf("shop", [taken("shop", "artisan schedule:work")])?.name).toBe("artisan schedule:work");
    expect(runnerOf("shop", [taken("shop", "artisan queue:work")])).toBeNull();
  });
});

const ACROSS: InsightsAcross = {
  sites: [],
  routes: [
    { site: "shop", route: { method: "GET", label: "/orders", kind: "route" as never, requests: 1, p95_ms: 1200, share: 0.5 } },
    { site: "blog", route: { method: "GET", label: "/", kind: "route" as never, requests: 40, p95_ms: 300, share: 0.5 } },
  ],
  queries: [{ site: "shop", query: { fingerprint: "select * from orders", count: 10, total_ms: 800, mean_ms: 80 } }],
  pulse: {
    cache_hits: 30,
    cache_misses: 10,
    cache_writes: 2,
    cache_keys: [{ site: "shop", key: "user:*", hits: 1, misses: 9 }, { site: "shop", key: "all", hits: 29, misses: 0 }],
    jobs_done: 0,
    jobs_failed: 0,
    log_warnings: 0,
    log_errors: 0,
    hosts: [{ site: "shop", host: "api.bank.test", count: 2, failed: 1, mean_ms: 200, max_ms: 300 }, { site: "shop", host: "slow.test", count: 10, failed: 0, mean_ms: 500, max_ms: 900 }],
  },
};

it("what weighs the most comes first, against the heaviest", () => {
  expect(slowRoutes(ACROSS, 5, true).map((r) => [r.about, r.more, r.share, r.bad])).toEqual([["shop", "1 request", 1, true], ["blog", "40 requests", 0.25, false]]);
  expect(slowQueries(ACROSS, 5, false)[0]).toMatchObject({ about: undefined, more: "10 × 80 ms", share: 1 });
  expect(hosts(ACROSS, 5, true).map((r) => [r.label, r.value])).toEqual([["slow.test", "500 ms"], ["api.bank.test", "1 failed"]]);
  expect(missed(ACROSS, 5, true).map((r) => r.label)).toEqual(["user:*"]);
  expect(hitRate(ACROSS)).toBe(75);
  expect(hitRate({ ...ACROSS, pulse: { ...ACROSS.pulse, cache_hits: 0, cache_misses: 0 } })).toBeNull();
});

describe("the words", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  });
  const now = Date.UTC(2027, 0, 2, 12);
  it("say in how long", () => {
    expect([now - 600_000, now, now + 300_000, now + 7_200_000, now + 5 * 86_400_000].map((at) => until(at, now))).toEqual(["late", "now", "in 5 min", "in 2 h", "in 5 days"]);
    expect(shortName("App\\Exceptions\\Refused")).toBe("Refused");
  });
  it("ask about an error with the steps of the site only", () => {
    const thrown = { class: "App\\Refused", message: "No", file: "app/Pay.php", line: 9 };
    const text = askAbout({ thrown, site: "shop", count: 3 }, { context: "", stack: [{ file: "vendor/x.php", line: 1, call: "x()", ours: false }, { file: "app/Pay.php", line: 9, call: "pay()", ours: true }] });
    expect(text).toContain("3 times so far");
    expect(text).toContain("- app/Pay.php:9 pay()");
    expect(text).not.toContain("vendor");
  });
  it("what was put away comes back when it happens again", () => {
    const f = { key: "k", last: now } as Fault;
    vi.spyOn(Date, "now").mockReturnValue(now);
    expect(isHidden(f, hideFault(f, true))).toBe(true);
    expect(isHidden({ ...f, last: now + 1 }, hiddenFaults())).toBe(false);
    expect(isHidden(f, hideFault(f, false))).toBe(false);
  });
});
