/* What an app's own pages ask that servers-data.js does not hold: measurements,
 * logs, packages, AWS, Lambda and WordPress, and the changes to Shield, the
 * Scanner and the Optimizer, which stick until the page is loaded again.
 * `__SHOT.app` picks a state: "off" (nothing set up yet), "empty", "error".
 */
(() => {
  const api = (globalThis.__MOCK_SERVER_API ??= {});
  const shot = globalThis.__SHOT || {};
  const state = shot.app ?? "";
  const NOW = Math.floor(new Date(2026, 10, 27, 11, 3).getTime() / 1000);
  const HOUR = 3600;
  const DAY = 86400;
  const fail = (...args) => globalThis.__MOCK_SERVER_FAIL(...args);
  const job = (lines, result) => globalThis.__MOCK_SERVER_JOB(lines, result);
  const iso = (ago) => new Date((NOW - ago) * 1000).toISOString().replace(".000", "");
  const copy = (value) => JSON.parse(JSON.stringify(value));

  const APPS = {
    shop: { app: "shop", domain: "shop.example.com", php: "8.5", framework: null, node: false },
    blog: { app: "blog", domain: "blog.example.com", php: "8.4", framework: "wordpress", node: false },
    console: { app: "console", domain: "app.example.com", php: "", framework: null, node: true, node_version: "24" },
  };
  api["GET /apps/:app"] ??= ({ params }) => ({ ...(APPS[params.app] ?? { ...APPS.shop, app: params.app }), branch: "main", env: "production", aliases: [], suspended: false, created_at: "2026-03-05", user: params.app });

  /** The same noise for the same moment, so that a refresh does not redraw the past. */
  const noise = (seed) => {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };
  const wave = (t, low, high, seed) => {
    const day = 0.5 - 0.5 * Math.cos((((t + 3 * HOUR) % DAY) / DAY) * 2 * Math.PI);
    return low + (high - low) * (0.72 * day + 0.28 * noise(Math.floor(t / 300) + seed));
  };
  const RANGES = { "1h": [HOUR, 60], "6h": [6 * HOUR, 120], "24h": [DAY, 360], "7d": [7 * DAY, 2520], "30d": [30 * DAY, 10800] };
  const INCIDENT = NOW - 5 * HOUR;
  const VALUES = {
    cpu: (t) => wave(t, 6, 46, 1) + (noise(t) > 0.985 ? 30 : 0),
    mem_mb: (t) => 240 + wave(t, 0, 160, 2),
    req: (t) => wave(t, 40, 420, 3),
    http_5xx: (t) => (Math.abs(t - INCIDENT) < 900 ? 14 : noise(t + 5) > 0.97 ? 2 : 0),
    http_ms: (t) => (Math.abs(t - INCIDENT) < 900 ? 1900 : wave(t, 70, 190, 4)),
    http_ok: (t) => (Math.abs(t - INCIDENT) < 900 ? 0 : 1),
    fpm_procs: (t) => Math.round(wave(t, 2, 11, 5)),
    fpm_max: () => 12,
    fpm_saturated: (t) => (Math.abs(t - INCIDENT) < 900 ? 1 : 0),
    workers_up: () => 2,
    workers_total: () => 2,
  };
  Object.assign(api, {
    "GET /apps/:app/metrics": ({ params, query }) => {
      const [span, step] = RANGES[query.range] ?? RANGES["24h"];
      const to = Math.floor(NOW / step) * step;
      const names = String(query.metrics ?? "cpu").split(",");
      const series = Object.fromEntries(
        names.map((name) => {
          const without = state === "empty" || (params.app !== "shop" && name.startsWith("fpm")) || (params.app === "console" && name.startsWith("workers"));
          const points = [];
          for (let t = to - span; t <= to && !without; t += step) {
            if (t > NOW - 9 * HOUR && t < NOW - 8.4 * HOUR) continue;
            const value = VALUES[name]?.(t) ?? 0;
            points.push([t, Math.round(value * 10) / 10, Math.round(value * (1 + 0.5 * noise(t + 9)) * 10) / 10]);
          }
          return [name, points];
        }),
      );
      return { subject: params.app, range: query.range, step, from: to - span, to, source: "1m", series };
    },
    "GET /metrics/uptime": ({ query }) => {
      const today = Math.floor(NOW / DAY) * DAY;
      const days = Array.from({ length: 30 }, (_, i) => [today - (29 - i) * DAY, state === "empty" || i < 3 ? null : i === 29 ? 97.71 : i === 17 ? 99.86 : 100]);
      return { app: query.app ?? null, days, uptime: 99.91, checks: 38880, down_minutes: 35, avg_ms: 124, incidents: 2, events: [{ ts: INCIDENT, status: "crit", summary: "HTTP 503" }] };
    },
  });
  const EVENTS = [
    { ts: INCIDENT + 1080, source: "health", status: "ok", summary: "answers again after 18 minutes" },
    { ts: INCIDENT - 600, source: "health", status: "crit", summary: "HTTP 503 from https://shop.example.com/up" },
    { ts: INCIDENT - 700, source: "deploy", status: "ok", summary: "deploy: release 129 is live" },
    { ts: NOW - 22 * HOUR, source: "monitor", status: "warn", summary: "CPU above 90% for 5 minutes" },
    { ts: NOW - 50 * HOUR, source: "deploy", status: "crit", summary: "deploy: release 128 failed" },
    { ts: NOW - 52 * HOUR, source: "deploy", status: "ok", summary: "deploy: release 127 is live" },
  ];
  const eventsBefore = api["GET /metrics/events"];
  api["GET /metrics/events"] = (call) => {
    if (!call.query.app && eventsBefore) return eventsBefore(call);
    const span = RANGES[call.query.range]?.[0] ?? DAY;
    return { events: state === "empty" ? [] : EVENTS.filter((e) => e.ts >= NOW - span).map((e) => ({ ...e, subject: call.query.app ?? "shop" })) };
  };

  const stamp = (t) => {
    const d = new Date(t * 1000);
    const two = (n) => String(n).padStart(2, "0");
    return { iso: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`, clf: `${two(d.getDate())}/Nov/${d.getFullYear()}:${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} +0000` };
  };
  const PATHS = ["GET / ", "GET /products ", "POST /livewire/update ", "GET /products/derby-nero ", "GET /api/v1/cart ", "GET /wp-login.php ", "GET /build/assets/app-4f1c2a.js "];
  const access = (page) =>
    Array.from({ length: 100 }, (_, i) => {
      const t = NOW - (page - 1) * 700 - (99 - i) * 7;
      const pick = PATHS[Math.floor(noise(t) * PATHS.length)];
      return `${["198.51.100.23", "203.0.113.9", "192.0.2.77"][i % 3]} - - [${stamp(t).clf}] "${pick}HTTP/2.0" ${pick.includes("wp-login") ? 404 : i === 60 ? 500 : 200} ${1000 + Math.floor(noise(t + 1) * 90000)} "https://shop.example.com/" "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) Safari/605.1.15"`;
    });
  const laravel = () => [
    `[${stamp(NOW - 5400).iso}] production.INFO: Order #48211 paid {"order":48211,"total":"129.00"}`,
    `[${stamp(NOW - 4100).iso}] production.ERROR: cURL error 28: Operation timed out after 10001 milliseconds for https://api.shipping.example.net/v2/rates {"exception":"[object] (GuzzleHttp\\\\Exception\\\\ConnectException(code: 0))"}`,
    "[stacktrace]",
    "#0 /home/shop/releases/129/vendor/guzzlehttp/guzzle/src/Handler/CurlFactory.php(158): GuzzleHttp\\Handler\\CurlFactory::createRejection()",
    "#1 /home/shop/releases/129/app/Services/Shipping/Rates.php(44): App\\Services\\Shipping\\Rates->fetch()",
    `[${stamp(NOW - 2000).iso}] production.WARNING: Stock below 5 for sku DERBY-42 {"sku":"DERBY-42","left":3}`,
    `[${stamp(NOW - 310).iso}] production.INFO: Order #48212 paid {"order":48212,"total":"89.50"}`,
  ];
  const LOGS = {
    laravel: (app) => [{ path: `/home/${app}/shared/storage/logs/laravel.log`, lines: laravel, pages: 1 }],
    nginx: (app) => [{ path: `/home/${app}/logs/nginx-access.log`, lines: access, pages: 19 }, { path: `/home/${app}/logs/nginx-error.log`, lines: () => [], pages: 1 }],
    php: (app) => [{ path: `/home/${app}/logs/php-fpm-error.log`, lines: () => [`[${stamp(NOW - 7200).iso}] NOTICE: [pool ${app}] child 41011 started`, `[${stamp(NOW - 3600).iso}] WARNING: [pool ${app}] server reached pm.max_children setting (12), consider raising it`], pages: 1 }],
    worker: (app) => [{ path: `/home/${app}/logs/worker-default.log`, lines: () => Array.from({ length: 12 }, (_, i) => `  ${stamp(NOW - (12 - i) * 45).iso} App\\Jobs\\${i % 2 ? "SyncInventory ............ 410ms DONE" : "SendInvoice ............... 1s FAIL"}`), pages: 1 }],
    deploy: (app) => [{ path: `/home/${app}/logs/deploy.log`, lines: () => ["deploy:prepare", "deploy:vendors", "artisan:migrate", "artisan:optimize", "deploy:publish"].map((task, i) => `[${stamp(INCIDENT - 800 + i * 9).iso}] task ${task}`), pages: 1 }],
    wordpress: () => [],
    node: (app) => [{ path: `/home/${app}/logs/node.log`, lines: () => ["Listening on 127.0.0.1:3100", "GET /api/health 200 3ms"], pages: 1 }],
  };
  api["GET /apps/:app/logs"] = ({ params, query }) => {
    const type = query.type ?? "all";
    const page = Number(query.page ?? 1);
    const all = type === "all" ? ["laravel", "nginx", "php", "worker", "deploy"] : [type];
    const files = state === "empty" ? [] : all.flatMap((t) => LOGS[t]?.(params.app) ?? []);
    return {
      app: params.app, type, page, per_page: 100, available_types: ["laravel", "nginx", "php", "worker", "deploy"], app_log: "laravel", warnings: [],
      files: files.map((f) => ({ path: f.path, total_lines: f.pages * 100, page, per_page: 100, total_pages: f.pages, lines: f.lines(page) })),
    };
  };

  const PACKAGES = [
    ["composer", "laravel", "framework", "v13.2.0", "MIT"], ["composer", "laravel", "octane", "v2.9.1", "MIT"], ["composer", "laravel", "horizon", "v5.33.0", "MIT"], ["composer", "livewire", "livewire", "v3.6.4", "MIT"],
    ["composer", "guzzlehttp", "guzzle", "7.10.0", "MIT"], ["composer", "spatie", "laravel-permission", "6.21.0", "MIT"], ["composer", "symfony", "http-kernel", "v7.3.4", "MIT"], ["composer", "phpunit", "phpunit", "12.3.8", "BSD-3-Clause", true],
    ["composer", "example-org", "invoices", "1.4.0", ""], ["npm", "", "vite", "7.1.5", "MIT", true], ["npm", "", "tailwindcss", "4.1.13", "MIT", true], ["npm", "@alpinejs", "focus", "3.15.0", "MIT"],
  ];
  Object.assign(api, {
    "GET /apps/:app/sbom": ({ params, query }) => {
      if (state === "off") throw fail(409, "conflict", `'${params.app}' has no live release yet: deploy it first.`);
      if (query.format !== "summary") return { bomFormat: "CycloneDX", specVersion: "1.6", components: [] };
      const rows = PACKAGES.filter((p) => query.dev || !p[5]);
      const counts = {};
      for (const [ecosystem] of rows) counts[ecosystem] = (counts[ecosystem] ?? 0) + 1;
      return {
        app: params.app, release: "129", commit: "3f9c2a1e7b8d4c6f0a2e5b9d1c3f7a8e2b4d6c0f", generated_at: iso(0), sources: ["composer.lock", "package-lock.json"], warnings: [], counts, total: rows.length,
        components: rows.map(([ecosystem, group, name, version, licence, dev = false]) => ({ ecosystem, group, name, version, purl: `pkg:${ecosystem}/${group ? `${group}/` : ""}${name}@${version}`, licenses: licence ? [licence] : [], dev })),
      };
    },
  });

  const SETUP = "AWS is not set up on this server: cipi aws setup";
  const aws = {
    app: "shop", target: "laravel", region: "eu-south-1", user: "cipi-shop", key_id: "AKIAEXAMPLE7SHOP",
    mail: { domain: "shop.example.com", attached: true, verified: false, dkim_status: "PENDING", sandbox: true, max_24h: 200, records: [
      { type: "CNAME", name: "k1abc._domainkey.shop.example.com", value: "k1abc.dkim.amazonses.com" },
      { type: "CNAME", name: "k2def._domainkey.shop.example.com", value: "k2def.dkim.amazonses.com" },
      { type: "TXT", name: "_dmarc.shop.example.com", value: "v=DMARC1; p=none" },
    ] },
    storage: { bucket: "cipi-shop-files-eu", public: ["media/"], attached: true },
    database: { instance: "cipi-shared-db", engine: "mariadb", version: "11.4.5", name: "shop", user: "shop", attached: false, pending: false, since: null, copied: true, shared: true, class: "db.t4g.small", status: "available", endpoint: "cipi-shared-db.abc.eu-south-1.rds.amazonaws.com", port: 3306 },
    cache: null,
    queues: { names: ["default", "mail"], attached: true, queues: [{ queue: "default", name: "shop-cipi-default", waiting: 12, in_flight: 2 }, { queue: "mail", name: "shop-cipi-mail", waiting: 0, in_flight: 0 }] },
  };
  const lambda = {
    app: "shop", enabled: true, mode: "offload", memory: 1024, timeout: 60, concurrency: 20, concurrency_reserved: true, routes: ["/reports/", "/api/export/"], version: "14", alias_version: "14", release: "128", release_on_ec2: "129", in_sync: false,
    deployed_at: iso(3 * DAY), php: "8.5", arch: "arm64", functions: { web: "cipi-shop-web", artisan: "cipi-shop-artisan" }, env: { synced_at: iso(3 * DAY), ssm: 21, inline: 14 }, primary: null,
  };
  if (state === "primary") {
    Object.assign(lambda, { mode: "primary", timeout: 28, routes: [], in_sync: true, release: "129", primary: { domains: ["shop.example.com"], origin: "origin.example.com", assets: ["build", "favicon.ico"], routes_vps: ["/ws/"], api_endpoint: "https://a1b2c3.execute-api.eu-south-1.amazonaws.com", cert_status: "PENDING_VALIDATION", cert_records: [{ type: "CNAME", name: "_a1b2.shop.example.com", value: "_c3d4.acm-validations.aws" }], distribution_domain: "d111abcdef8.cloudfront.net", live: false, cutover_at: null, failback_at: null } });
  }
  if (state === "primary" && shot.certificate) Object.assign(lambda.primary, { cert_status: "ISSUED", cert_records: [] });
  else if (lambda.primary) lambda.primary.distribution_domain = null;
  if (state === "off") {
    Object.assign(aws, { user: null, key_id: null, mail: null, storage: null, database: null, cache: null, queues: null });
    Object.assign(lambda, { enabled: false, version: null, release: null });
  }
  Object.assign(api, {
    "GET /apps/:app/aws": () => {
      if (state === "error") throw fail(409, "conflict", SETUP);
      return copy(aws);
    },
    "GET /apps/:app/aws/doctor": () => ({ ok: false, checks: [
      { status: "ok", item: "the key of cipi-shop answers", hint: "" },
      { status: "ok", item: "the bucket cipi-shop-files-eu can be written", hint: "" },
      { status: "warn", item: "SES is in the sandbox", hint: "Ask AWS for production access: only verified addresses receive mail until then." },
      { status: "fail", item: "shop.example.com is not verified", hint: "Add the three DNS records, then check again." },
    ] }),
    "POST /apps/:app/aws/cache": ({ body }) => {
      aws.cache = { instance: "cipi-shared-cache", user: "shop", prefix: "shop:", sessions: Boolean(body.sessions), attached: true, pending: false, shared: !body.dedicated, class: "cache.t4g.micro", version: "8.0", status: "available" };
      return job(["→ The user of the cache", "→ Writing the .env", "✓ The cache of shop is on AWS"]);
    },
    "GET /apps/:app/serverless": () => {
      if (state === "error") throw fail(409, "conflict", "Lambda is not set up on this server: cipi serverless setup");
      return copy(lambda);
    },
    "POST /apps/:app/serverless": ({ body }) => {
      Object.assign(lambda, body, { enabled: true });
      return job(["→ Packaging release 129", "→ Uploading 48 MB", "✓ Version 15 is live"]);
    },
    "POST /apps/:app/serverless/cutover": () => {
      Object.assign(lambda.primary, { live: true, cutover_at: iso(0) });
      return job(["→ The certificate, CloudFront and its address", "✓ All answer", "Change this record at your DNS provider:", "  shop.example.com  CNAME  d111abcdef8.cloudfront.net"]);
    },
    "POST /apps/:app/serverless/failback": () => {
      Object.assign(lambda.primary, { live: false, failback_at: iso(0) });
      return job(["Put this record back at your DNS provider:", "  shop.example.com  A  203.0.113.10"]);
    },
    "GET /apps/:app/serverless/doctor": ({ query }) => ({ checks: [
      { status: "ok", item: "the database answers from the VPC", hint: "" },
      { status: "ok", item: "sessions are in Redis", hint: "" },
      { status: query.mode === "primary" ? "fail" : "warn", item: "files are written to the local disk", hint: "Put the app's files on S3 first: AWS → Storage." },
    ] }),
    "GET /apps/:app/serverless/logs": () => ({ lines: ["START RequestId: 8f1c Version: 14", "GET /reports/2026-11 200 1842ms", "REPORT RequestId: 8f1c Duration: 1842.10 ms Memory Size: 1024 MB Max Memory Used: 212 MB", "[ERROR] Task timed out after 60.00 seconds", "START RequestId: 2b7e Version: 14"] }),
    "GET /apps/:app/serverless/eject": () => ({ filename: "serverless.yml", yaml: "service: shop\nprovider:\n  name: aws\n  region: eu-south-1\n" }),
  });

  const wordpress = {
    app: "blog", domain: "blog.example.com", wordpress: true, wp_cli: true, version: "6.8.2", managed: "files", site_url: "https://blog.example.com", core_update: { version: "6.8.3", type: "minor" }, can_update: true, snapshots: 2, updates: 5,
    plugins: [
      { name: "woocommerce", status: "active", version: "9.4.2", update: "available", update_version: "9.5.1" },
      { name: "wordpress-seo", status: "active", version: "23.9", update: "available", update_version: "24.0" },
      { name: "contact-form-7", status: "active", version: "6.0.1", update: "none", update_version: "" },
      { name: "redis-cache", status: "active", version: "2.5.4", update: "none", update_version: "" },
      { name: "classic-editor", status: "inactive", version: "1.6.5", update: "available", update_version: "1.6.7" },
    ],
    themes: [
      { name: "twentytwentyfive", status: "active", version: "1.0", update: "none", update_version: "" },
      { name: "twentytwentyfour", status: "inactive", version: "1.2", update: "available", update_version: "1.3" },
    ],
  };
  if (state === "empty") Object.assign(wordpress, { core_update: null, updates: 0, plugins: wordpress.plugins.map((p) => ({ ...p, update: "none", update_version: "" })), themes: wordpress.themes.map((t) => ({ ...t, update: "none", update_version: "" })) });
  if (state === "git") Object.assign(wordpress, { managed: "git", can_update: false });
  let snapshots = [
    { id: "20261120-031502", what: "plugins", reason: "before update", at: iso(7 * DAY), version: "6.8.2", paths: ["wp-content/plugins"], db_bytes: 18400000, files_bytes: 61200000 },
    { id: "20261106-031455", what: "core", reason: "before update", at: iso(21 * DAY), version: "6.8.1", paths: ["wp-admin", "wp-includes", "*.php"], db_bytes: 18100000, files_bytes: 24800000 },
  ];
  delete api["GET /apps/blog/wordpress"];
  delete api["GET /apps/blog/wordpress/snapshots"];
  Object.assign(api, {
    "GET /apps/:app/wordpress": ({ params }) => {
      if (state === "error") throw fail(422, "invalid", `'${params.app}' does not run WordPress`);
      if (state === "off") return { ...copy(wordpress), wp_cli: false, plugins: [], themes: [], updates: 0, core_update: null };
      return copy(wordpress);
    },
    "GET /apps/:app/wordpress/snapshots": () => copy(state === "empty" ? [] : snapshots),
    "POST /apps/:app/wordpress/update": ({ body }) => {
      const done = (row) => (!body.only?.length || body.only.includes(row.name)) && row.update === "available";
      const kinds = body.what === "all" ? ["core", "plugins", "themes"] : [body.what];
      if (kinds.includes("core") && wordpress.core_update) Object.assign(wordpress, { version: wordpress.core_update.version, core_update: null });
      for (const kind of kinds) for (const row of wordpress[kind] ?? []) if (done(row)) Object.assign(row, { version: row.update_version, update: "none", update_version: "" });
      if (!body.no_snapshot) snapshots = [{ ...snapshots[0], id: "20261127-110320", at: iso(0), what: body.what }, ...snapshots];
      return job(["→ Snapshot of the database and the files", "→ Updating", "✓ The site answers with 200"]);
    },
    "POST /apps/:app/wordpress/login": () => ({ url: "https://blog.example.com/wp-login.php?cipi_token=EXAMPLE", user: "admin", expires_in: 300 }),
  });

  /** A part of a page that a change can write to, starting from what servers-data.js answers. */
  const kept = (path, change) => {
    const key = `GET /apps/:app/${path}`;
    const values = {};
    const first = {};
    api[key] = (call) => {
      const app = call.params.app;
      if (!values[app]) {
        const read = first[app] ?? api[`GET /apps/${app}/${path}`] ?? before;
        values[app] = change(copy(read(call)));
      }
      return copy(values[app]);
    };
    const before = kept.before[key];
    for (const app of ["shop", "blog"]) {
      const own = api[`GET /apps/${app}/${path}`];
      if (own) {
        first[app] = own;
        delete api[`GET /apps/${app}/${path}`];
      }
    }
    return (app) => values[app];
  };
  kept.before = { ...api };

  const shield = kept("shield", (s) => (state === "off" ? { ...s, active: false, rate: [], ip: [], block: [], bots: { lists: [], custom: [] }, waf: { ...s.waf, mode: "off", exclusions: [], skip: [], installed: false, running: false, last_24h: { blocked: 0, would_block: 0, flagged: 0 } } } : s));
  const scanner = kept("secscan", (s) => (state === "off" ? { ...s, enabled: false, last: null, counts: {}, open: 0, errors_open: 0 } : s));
  const optimizer = kept("optimizer", (s) => (state === "off" ? { ...s, enabled: false, has_file: false, source: null, version: null, applied_at: null, summary: {} } : s));
  const analytics = kept("analytics", (s) => (state === "empty" ? { ...s, empty: true, timeline: [], totals: {}, previous: null } : s));
  void analytics;
  const tm = { en: { "Aggiungi al carrello": "Add to cart", "Spedizione gratuita": "Free shipping" }, de: { "Aggiungi al carrello": "In den Warenkorb", "Spedizione gratuita": "Kostenloser Versand" } };
  Object.assign(api, {
    "PUT /apps/:app/shield": ({ params, body }) => {
      const rules = typeof body.rules === "string" ? JSON.parse(body.rules) : body.rules;
      const now = shield(params.app);
      Object.assign(now, rules, { waf: { ...now.waf, ...rules.waf }, active: true });
      return job(["→ nginx: testing the rules", "✓ nginx reloaded", `✓ Shield of ${params.app} is applied`]);
    },
    "POST /apps/:app/waf/test": ({ body }) => {
      const bad = /'|<script|\.\.\//i.test(decodeURIComponent(`${body.path} ${body.data ?? ""}`));
      return { blocked: bad, would_block: false, score: bad ? 10 : 0, threshold: 5, ms: 1.8, rules: bad ? [{ id: 942100, msg: "SQL Injection Attack Detected via libinjection", data: "Matched Data: 1' OR '1'='1 found within ARGS:id" }] : [] };
    },
    "PUT /apps/:app/secscan": ({ params, body }) => Object.assign(scanner(params.app), body.settings),
    "POST /apps/:app/secscan": ({ params, body }) => {
      Object.assign(scanner(params.app), body, { enabled: true });
      return job(["→ The Security Scanner", "✓ On"]);
    },
    "POST /apps/:app/secscan/scan": () => job(["→ TLS and headers", "→ Exposed files", "→ Dependencies", "✓ Score 71 (C), 5 issues"]),
    "GET /apps/:app/secscan/reports/:id": (call) => (api["GET /apps/shop/secscan/report"] ?? api["GET /apps/:app/secscan/report"])(call),
    "GET /apps/:app/secscan/reports/:id/page": () => ({ output: "<!doctype html><title>Report</title><h1>Security report</h1>" }),
    "PUT /apps/:app/optimizer": ({ params, body }) => {
      optimizer(params.app).enabled = body.enabled;
      return job(["✓ The Optimizer is " + (body.enabled ? "on" : "off")]);
    },
    "POST /apps/:app/optimizer/init": ({ params }) => {
      Object.assign(optimizer(params.app), { has_file: true, source: { enabled: false, rules: [], redirects: [] } });
      return { output: "✓ optimizer.json written" };
    },
    "PUT /apps/:app/optimizer/rules": ({ params, body }) => {
      const now = optimizer(params.app);
      Object.assign(now, { source: typeof body.rules === "string" ? JSON.parse(body.rules) : body.rules, version: (now.version ?? 0) + 1, applied_at: iso(0), has_file: true });
      return job(["→ Checking the rules", "→ nginx: testing", `✓ Version ${now.version} is live`]);
    },
    "POST /apps/:app/optimizer/preview": ({ body }) => ({
      path: body.path, changed: true, added: 3, removed: 2, before_bytes: 48210, after_bytes: 48377,
      diff: ` <head>\n-  <title>Scarpe</title>\n+  <title>Shop: scarpe fatte a mano</title>\n+  <meta name="description" content="Scarpe fatte a mano in Italia, spedite in 48 ore.">\n   <link rel="stylesheet" href="/build/assets/app-9be01d.css">\n@@\n-  <img class="product" src="/img/derby.webp">\n+  <img class="product" src="/img/derby.webp" loading="lazy" decoding="async">\n </body>`,
    }),
    "GET /apps/:app/optimizer/tm/:lang": ({ params }) => ({ language: params.lang, count: Object.keys(tm[params.lang] ?? {}).length, translations: tm[params.lang] ?? {} }),
    "PUT /apps/:app/optimizer/tm/:lang": ({ params, body }) => {
      const words = (tm[params.lang] ??= {});
      for (const [text, translation] of Object.entries(body.entries)) {
        if (translation === null) delete words[text];
        else words[text] = translation;
      }
      return { language: params.lang, translations: words };
    },
  });
})();
