/*
 * Fixtures for Observability: see ../mock.js. What each site is made with comes
 * from its entry; the errors, the logs and the queues are of a shop, a CRM and
 * a blog. `observe: "quiet"` is a day without errors.
 */
(() => {
  const shot = { ...Object.fromEntries(new URLSearchParams(location.search)), ...globalThis.__SHOT };
  const now = Date.now();
  const MIN = 60_000;
  const GB = 1024 ** 3;
  const quiet = shot.observe === "quiet";
  const step = (file, line, call, ours = !file.startsWith("vendor/") && !file.startsWith("wp-includes/")) => ({ file, line, call, ours });
  const fw = (n) => Array.from({ length: n }, (_, i) => step(`vendor/laravel/framework/src/Illuminate/Pipeline/Pipeline.php`, 170 + i, "Illuminate\\Pipeline\\Pipeline->Illuminate\\Pipeline\\{closure}(Object(Illuminate\\Http\\Request))"));
  const at = (site, file, every, n) => ({ site, source: file, times: Array.from({ length: n }, (_, i) => now - 2 * MIN - i * every * MIN) });

  const faults = [
    { ...at("crm", "/Users/dev/Sites/crm/storage/logs/laravel.log", 7, 14), level: "error", thrown: { class: "Illuminate\\Database\\QueryException", message: "SQLSTATE[42S22]: Column not found: 1054 Unknown column 'customers.tier' in 'where clause' (Connection: mysql, SQL: select * from `customers` where `tier` = gold order by `name` asc)", file: "app/Http/Controllers/CustomerController.php", line: 42 },
      stack: [step("vendor/laravel/framework/src/Illuminate/Database/Connection.php", 824, "Illuminate\\Database\\Connection->runQueryCallback('select * from `c...', Array, Object(Closure))"), step("vendor/laravel/framework/src/Illuminate/Database/Connection.php", 778, "Illuminate\\Database\\Connection->run('select * from `c...', Array, Object(Closure))"), step("app/Models/Customer.php", 61, "Illuminate\\Database\\Eloquent\\Builder->get()"), step("app/Http/Controllers/CustomerController.php", 42, "App\\Models\\Customer::ofTier('gold')"), ...fw(31), step("public/index.php", 20, "Illuminate\\Foundation\\Application->handleRequest(Object(Illuminate\\Http\\Request))")],
      context: '{"userId":3,' },
    { ...at("acme-shop", "/Users/dev/Sites/acme-shop/storage/logs/laravel.log", 11, 3), level: "error", thrown: { class: "App\\Exceptions\\PaymentRefused", message: "The bank refused the payment of order 1042: insufficient funds", file: "app/Services/Payments.php", line: 88 },
      stack: [step("app/Services/Payments.php", 88, "App\\Services\\Payments->charge(Object(App\\Models\\Order))"), step("app/Jobs/ChargeCard.php", 31, "App\\Services\\Payments->charge(Object(App\\Models\\Order))"), ...fw(22)], context: '{"order":1042,"attempt":2,' },
    { ...at("blog", "/Users/dev/Sites/blog/wp-content/debug.log", 18, 2), level: "critical", thrown: { class: "TypeError", message: "count(): Argument #1 ($value) must be of type Countable|array, null given", file: "wp-content/plugins/related-posts/related.php", line: 117 },
      stack: [step("wp-includes/class-wp-hook.php", 324, "related_posts_box(Object(WP_Post))"), step("wp-content/plugins/related-posts/related.php", 117, "count(NULL)")], context: "" },
    { ...at("portal", "/Users/dev/Sites/portal/var/log/dev.log", 26, 1), level: "critical", thrown: { class: "Symfony\\Component\\HttpKernel\\Exception\\NotFoundHttpException", message: 'No route found for "GET https://portal.test/inviocces"', file: "vendor/symfony/http-kernel/EventListener/RouterListener.php", line: 149 }, stack: [], context: "" },
  ].map((f, i) => ({ key: `0${i}c0de`, count: f.times.length, first: f.times[f.times.length - 1], last: f.times[0], shared: false, offset: 4000 + i * 900, source_name: f.source.replace(/^.*?Sites\/[^/]+\//, ""), ...f }));
  const asFault = ({ stack: _, context: __, ...f }) => f;

  const LOGS = { laravel: "storage/logs/laravel.log", symfony: "var/log/dev.log", statamic: "storage/logs/laravel.log", wordpress: "wp-content/debug.log", laravel_rust: "storage/logs/laravel.log" };
  const SAID = [
    ["info", "Invoice 2031 sent to billing@northwind.test", '{"invoice":2031,"took_ms":412}'],
    ["debug", "Cache key customers.index.page.1 rebuilt", ""],
    ["warning", "Stripe answered in 2.4 s", '{"endpoint":"/v1/payment_intents"}'],
    ["info", "Import of customers.csv done: 1,204 rows, 3 skipped", '{"rows":1204,"skipped":3}'],
    ["notice", "Maatwebsite\\Excel\\Sheet::macro() is deprecated", ""],
    ["info", "alex signed in", '{"user":3,"ip":"127.0.0.1"}'],
    ["debug", "Mail queued: App\\Mail\\InvoiceReminder", ""],
  ];
  const site = (name) => globalThis.__SITES().find((s) => s.name === name);
  const sourcesOf = (s) => {
    const list = [];
    const main = LOGS[s.framework];
    if (main) list.push({ site: s.name, name: main, path: `/Users/dev/Sites/${s.name}/${main}`, bytes: 48_200 + s.name.length * 7_100, at: now - s.name.length * 3 * MIN });
    if (s.name === "crm") list.push({ site: s.name, name: "queue.log", path: "/Users/dev/Library/Application Support/sh.cipi.Cipi/site-processes/crm/queue.log", bytes: 9_120, at: now - MIN });
    return list;
  };
  const entriesOf = (path, whose) => {
    const errors = faults.filter((f) => f.source === path).flatMap((f) => f.times.slice(0, 4).map((t, i) => ({ offset: f.offset + i * 7, at: t, level: f.level, thrown: f.thrown, stack: f.stack, context: f.context, message: f.thrown.message })));
    const rest = Array.from({ length: 60 }, (_, i) => {
      const [level, message, context] = SAID[i % SAID.length];
      return { offset: 90_000 - i * 211, at: now - i * 3.7 * MIN, level, message, context, thrown: null, stack: [] };
    });
    return [...errors, ...rest].sort((a, b) => b.at - a.at).map((e) => ({ site: null, channel: "local", ...e, ...(whose ? {} : { site: "status-page" }) }));
  };

  const wave = (i, base, by) => base + Math.sin(i / 5) * by + Math.sin(i / 2.3) * by * 0.4;
  let turn = 0;
  const machine = () => {
    turn += 1;
    return {
      cores: 10,
      memory: 32 * GB,
      disk: [994 * GB, 412 * GB],
      samples: Array.from({ length: 90 }, (_, i) => ({ at: Date.now() - (89 - i) * 4000, cpu: Math.max(3, wave(i + turn, 21, 9)), memory: wave(i + turn, 17.6, 0.5) * GB })),
      taken: [
        { name: "MySQL", site: null, kind: "service", processes: 1, cpu: 3.1, memory: 0.46 * GB, since: now - 9 * 3600_000 },
        { name: "PHP 8.4", site: null, kind: "php", processes: 7, cpu: 21.4, memory: 0.31 * GB, since: now - 9 * 3600_000 },
        { name: "vite", site: "crm", kind: "site", processes: 2, cpu: 1.2, memory: 0.19 * GB, since: now - 3600_000 },
        { name: "artisan queue:work", site: "crm", kind: "site", processes: 1, cpu: 0.4, memory: 0.07 * GB, since: now - 3600_000 },
        { name: "PHP 8.3", site: null, kind: "php", processes: 2, cpu: 0, memory: 0.06 * GB, since: now - 9 * 3600_000 },
        { name: "Redis", site: null, kind: "service", processes: 1, cpu: 0.3, memory: 0.02 * GB, since: now - 9 * 3600_000 },
        { name: "Cipi", site: null, kind: "cipi", processes: 1, cpu: 0.6, memory: 0.04 * GB, since: now - 9 * 3600_000 },
      ].sort((a, b) => b.memory - a.memory),
    };
  };

  // ── queues, as the databases answer ──
  const set = (columns, ...rows) => ({ outcomes: [{ sql: "", sets: [{ columns: columns.map((name) => ({ name, type_name: "", kind: "text" })), rows, more: false }], done: { affected: null, last_id: null, notes: [], stopped: false }, error: null, took_ms: 2 }], transaction: "none", database: null });
  const seconds = (ago) => String(Math.floor((now - ago * MIN) / 1000));
  const day = (ago) => new Date(now - ago * MIN).toISOString().slice(0, 19).replace("T", " ");
  const gone = {};
  const failed = {
    "acme-shop": [["af2c", "ChargeCard", "App\\Exceptions\\PaymentRefused: The bank refused the payment of order 1042: insufficient funds in /Users/dev/Sites/acme-shop/app/Services/Payments.php:88", 4], ["b11e", "ChargeCard", "App\\Exceptions\\PaymentRefused: The bank refused the payment of order 1039: card expired in /Users/dev/Sites/acme-shop/app/Services/Payments.php:88", 31], ["c902", "SyncStock", "Illuminate\\Http\\Client\\ConnectionException: cURL error 28: Operation timed out after 10001 milliseconds in /Users/dev/Sites/acme-shop/vendor/laravel/framework/src/Illuminate/Http/Client/PendingRequest.php:1091", 95]],
  };
  const rows = (name, sql) => {
    const shop = name === "acme-shop";
    const crm = name === "crm";
    if (/queue_name|actionscheduler/.test(sql)) return /queue_name = 'failed'|failed'/.test(sql) ? set(["id"]) : set(["queue", "waiting", "running", "later", "oldest"], ...(name === "portal" ? [["async", "2", "0", "0", day(1)]] : []));
    if (/group by queue/.test(sql)) return set(["queue", "waiting", "running", "later", "oldest"], ...(shop ? [["default", "18", "0", "3", seconds(12)], ["payments", "4", "0", "0", seconds(6)]] : crm ? [["default", "3", "1", "0", seconds(0.3)], ["mail", "0", "0", "12", null]] : []));
    const left = (failed[name] ?? []).filter(([id]) => !gone[id]);
    if (/count\(\*\)/.test(sql)) return set(["failures"], [String(left.length)]);
    if (/failed_jobs order/.test(sql)) return set(["id", "uuid", "queue", "payload", "exception", "failed_at"], ...left.map(([id, job, why, ago], i) => [String(9 - i), id, "payments", JSON.stringify({ displayName: `App\\Jobs\\${job}` }), `${why}\nStack trace:\n#0 /Users/dev/Sites/acme-shop/app/Jobs/${job}.php(31): handle()\n#1 {main}`, day(ago)]));
    return set(["id", "name", "total_jobs", "pending_jobs", "failed_jobs", "cancelled_at", "created_at", "finished_at"], ...(crm ? [["b1", "Import customers.csv", "40", "11", "0", null, seconds(3), null]] : []));
  };
  const turnOf = (expression, command, description, minutes) => ({ expression, command, description, next_due_date: `${new Date(now + minutes * MIN).toISOString().slice(0, 19).replace("T", " ")} +00:00`, timezone: "UTC", repeat_seconds: null });
  const SCHEDULES = {
    crm: [turnOf("*/5 * * * *", "php artisan horizon:snapshot", null, 3), turnOf("0 * * * *", "php artisan invoices:remind", "Write to who has not paid", 38), turnOf("10 3 * * *", "php artisan backup:run", "Keep a copy of the database", 900)],
    "acme-shop": [turnOf("*/10 * * * *", "php artisan stock:sync", "Ask the warehouse what is left", 7), turnOf("0 6 * * 1", "php artisan report:weekly", null, 3100)],
  };
  const SAID_BY = [
    [/schedule:list/, (name) => [JSON.stringify(SCHEDULES[name] ?? [])]],
    [/cron event list/, () => [JSON.stringify([{ hook: "wp_version_check", next_run_gmt: day(-310), recurrence: "12 hours" }, { hook: "wp_scheduled_delete", next_run_gmt: day(-120), recurrence: "1 day" }])]],
    [/debug:scheduler/, () => ["default", " -------------- ----------------------------------- --------------------------------- ", "  Trigger        Provider                            Next Run                         ", " -------------- ----------------------------------- --------------------------------- ", `  every 1 day    App\\Message\\SendDailySalesReports  ${new Date(now + 500 * MIN).toUTCString()}`, " -------------- ----------------------------------- --------------------------------- "]],
    [/queue:retry (all|\S+)/, (name, id) => { for (const [f] of failed[name] ?? []) if (id === "all" || id === f) gone[f] = true; return ["", "   INFO  Pushing failed queue jobs back onto the queue.", "", ...(id === "all" ? Object.keys(gone) : [id]).map((f) => `  ${f} ........................................... 4ms DONE`)]; }],
    [/queue:forget (\S+)/, (_, id) => { gone[id] = true; return ["   INFO  Failed job deleted successfully."]; }],
    [/queue:flush/, (name) => { for (const [f] of failed[name] ?? []) gone[f] = true; return ["   INFO  All failed jobs deleted successfully."]; }],
  ];
  globalThis.__OBSERVE = {
    rows: (lane, sql) => rows(lane.slice("observe:".length), sql),
    said: (name, command) => {
      for (const [pattern, lines] of SAID_BY) {
        const found = pattern.exec(command);
        if (found) return lines(name, found[1]);
      }
      return null;
    },
  };

  const APPS = { laravel_rust: "laravel", statamic: "laravel" };
  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    observe_apps: () => globalThis.__SITES().map((s) => ({ site: s.name, app: APPS[s.framework] ?? s.framework ?? "php" })),
    observe_faults: ({ site: name, since }) => (quiet ? [] : faults.filter((f) => (!name || f.site === name) && f.last >= since && site(f.site)).map(asFault)),
    observe_logs: ({ site: name }) => [...globalThis.__SITES().filter((s) => !name || s.name === name).flatMap(sourcesOf), { site: null, name: "PHP 8.4", path: "/Users/dev/Library/Application Support/sh.cipi.Cipi/fpm-8.4-811.log", bytes: 4_210, at: now - 90 * MIN }],
    observe_log: ({ path, site: name, before }) => (before !== null && before < 50_000 ? { entries: [], from: 0, to: before } : { entries: entriesOf(path, name), from: 0, to: 92_000 }),
    observe_entry: ({ path, offset }) => entriesOf(path, "x").find((e) => e.offset === offset) ?? null,
    observe_empty_log: () => null,
    observe_machine: machine,
  };
})();
