/* The apps and the databases of the servers of servers.js. `__SHOT` options:
 * `noApps`, `appsFail`, `deploying` (running | queued | interrupted), `oldServer`
 * (one that lacks what came later), `keepJobs`, `noDbs`, `noDomain`, `ymlBlocked`, `uploading`. */
(() => {
  const shot = globalThis.__SHOT || {};
  const fail = (...args) => globalThis.__MOCK_SERVER_FAIL(...args);
  const job = (...args) => globalThis.__MOCK_SERVER_JOB(...args);
  const iso = (daysAgo, time = "09:12:00") => {
    const d = new Date(Date.UTC(2026, 10, 27 - daysAgo));
    return `${d.toISOString().slice(0, 10)}T${time}+0000`;
  };
  const app = (name, more = {}) => ({
    app: name, domain: `${name}.example.com`, aliases: [], env: "production", user: name, php: "8.4", engine: "mariadb", custom: false, docroot: null,
    repository: `git@github.com:acme/${name}.git`, branch: "main", type: "laravel", framework: null, node: false, node_mode: null, node_version: null,
    suspended: false, force_https: true, basic_auth: false, octane: false, preview_of: null, public_repository: false, webhook_auto: true,
    shared_dirs: [], switch: null, databases: [], redirect: null, redirects: [], proxies: [], www_redirect: null, horizon: false,
    created_at: iso(320), ...more,
  });
  let apps = shot.noApps ? [] : [
    app("shop", { aliases: ["www.shop.example.com", "store.example.com"], domain: "shop.example.com", php: "8.5", octane: "frankenphp", octane_port: 9001, databases: [{ name: "shop_reports", engine: "pgsql" }], shared_dirs: ["public/uploads"], horizon: true, redirects: [{ from: "/blog/", to: "https://blog.example.com/", code: 301, keep_path: true }, { from: "/sale", to: "/collections/winter-sale-2026", code: 302, keep_path: true }], proxies: [{ prefix: "/live/", upstream: "http://127.0.0.1:6001", strip_prefix: true, preserve_host: true, timeout: 3600, buffering: false }] }),
    app("shopcheckout", { preview_of: "shop", branch: "feature/checkout", domain: "feature-checkout.shop.example.com", env: "preview" }),
    app("shopvat", { preview_of: "shop", branch: "fix/vat-rounding", domain: "fix-vat-rounding.shop.example.com", env: "preview" }),
    app("shopstaging", { domain: "staging.shop.example.com", env: "staging", branch: "develop", basic_auth: true, php: "8.5" }),
    app("blog", { framework: "wordpress", custom: true, engine: null, docroot: "web", domain: "blog.example.com", repository: "git@github.com:acme/blog.git", databases: [{ name: "blog", engine: "mariadb" }] }),
    app("docs", { node: true, node_mode: "static", framework: "astro", engine: null, php: null, node_version: "24", domain: "docs.example.com" }),
    app("web", { node: true, node_mode: "ssr", framework: "next", engine: null, php: null, node_version: "22", domain: "www.example.com", aliases: ["example.com"], switch: "bluegreen" }),
    app("orders", { framework: "laravel-go", node: true, node_mode: "ssr", php: null, engine: "pgsql", node_version: "24", domain: "orders.example.com", switch: "bluegreen", databases: [{ name: "orders", engine: "pgsql" }] }),
    app("crm", { framework: "symfony", custom: true, engine: null, domain: "crm.example.com", databases: [{ name: "crm", engine: "pgsql" }] }),
    app("landing", { custom: true, engine: null, repository: "", branch: "", domain: "landing.example.org", force_https: false, docroot: "/", redirect: { enabled: true, to: "https://www.example.com", code: 301, keep_path: true } }),
    app("oldshop", { suspended: true, domain: "old-shop.example.com", php: "8.2" }),
  ];
  const run = (result, days, more = {}) => ({ result, kind: "deploy", release: "214", duration: 47, exit: result === "ok" ? 0 : 1, trigger: "webhook", branch: "main", started_at: iso(days, "09:11:13"), finished_at: iso(days, "09:12:00"), commit: "3f9c2ab1d0e4c7b85a6f1e2d3c4b5a6978899aab", subject: "Fix the invoice totals", ...more });
  const deploys = {
    shop: run("ok", 0, { finished_at: iso(0, "10:41:07") }),
    shopcheckout: run("ok", 0, { release: "9", subject: "Try the new checkout", finished_at: iso(0, "08:02:44") }),
    shopvat: run("failed", 1, { release: "3", subject: "Round the VAT per line" }),
    shopstaging: run("ok", 1, { release: "388", subject: "Merge the search of products" }),
    blog: run("ok", 12, { release: "31", subject: "Update WordPress to 7.0.1", trigger: "cli" }),
    docs: run("failed", 2, { release: "77", subject: "Move the guides", duration: 18 }),
    web: run("ok", 3, { release: "120", kind: "rollback", trigger: "rollback", subject: null }),
    orders: run("ok", 5, { release: "42", subject: "Add an index on created_at", duration: 131 }),
    crm: run("ok", 26, { release: "18", subject: "Send the reminders at seven" }),
    oldshop: null,
    landing: null,
  };
  const one = (name) => {
    const found = apps.find((a) => a.app === name);
    if (!found) throw fail(404, "not_found", `App '${name}' not found`);
    return found;
  };
  const old = () => {
    if (shot.oldServer) throw fail(503, "needs_newer_cipi", "This server's Cipi does not have this yet.");
  };
  const change = (name, more) => {
    apps = apps.map((a) => (a.app === name ? { ...a, ...more } : a));
    return one(name);
  };
  const HOUR = 3600;
  const at = (seconds) => new Date(Date.UTC(2026, 10, 27, 11, 3, 20) + seconds * 1000).toISOString();
  const deploysOf = (name) => name === "crm" ? [] : [
    { ago: 1420 * HOUR, took: 61, event: "published", release: "38", commit: "0c4e1f7a9b", subject: "Upgrade to Laravel 12", origin: "cipi-cli", trigger: "cli", operator: "andrea", ip: "203.0.113.7" },
    { ago: 700 * HOUR, took: 58, event: "published", release: "39", commit: "b51d02c8e4", subject: "Show stock on the product page", origin: "webhook", trigger: "webhook", claimed: { actor: "kim", source: "github" } },
    { ago: 320 * HOUR, took: 60, event: "published", release: "40", commit: "77a90e3d15", subject: "New checkout, step two of three: addresses with a postcode lookup and the choice of a pick-up point", origin: "webhook", trigger: "webhook", claimed: { actor: "kim", source: "github" } },
    { ago: 318 * HOUR, took: 4, event: "rollback", release: "39", commit: "b51d02c8e4", subject: "Show stock on the product page", origin: "panel", trigger: "rollback", operator: "", ip: "198.51.100.20" },
    { ago: 98 * HOUR, took: 57, event: "published", release: "41", commit: "5fe8c1a207", subject: "Fix the postcode lookup for Northern Ireland", origin: "webhook", trigger: "webhook", claimed: { actor: "andrea", source: "github" } },
    { ago: 27 * HOUR, took: 33, event: "failed", release: "42", commit: "91bd44e0ff", subject: "Add VAT id to customers", origin: "webhook", trigger: "webhook", claimed: { actor: "kim", source: "github" } },
    { ago: 2.2 * HOUR, took: 54, event: "published", release: "42", commit: "3f9c2ab1d0", subject: "Fix the invoice totals", origin: "webhook", trigger: "webhook", claimed: { actor: "kim", source: "github" } },
  ];
  const hookOf = (name) => name === "orders"
    ? { app: name, available: false, public: true, mode: "none" }
    : { app: name, available: true, mode: name === "shop" ? "server" : "agent", url: name === "shop" ? "https://webhooks.web-01.example.com/shop" : `https://${one(name).domain}/cipi/webhook`, token: "whsec_9f2c41d7a86b", branch: one(name).branch ?? "main", auto: one(name).webhook_auto !== false, ready: true, provider: "github", registered: name === "shop", in_sync: true };
  const keyOf = (name) => ({ app: name, public_key: `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGl4Zm9yIGV4YW1wbGUgb25seSBub3QgYSBrZXk ${name}@cipi`, type: "ED25519", fingerprint: "SHA256:p8Yk1sT5uX7zB3cD9eF4gH6jK8lN0pR2tV4wqWm2v0r", repository: one(name).repository, branch: one(name).branch ?? "main", needed: true, provider: "github", provider_label: "GitHub", token: name === "shop", registered: name === "shop", title: `cipi ${name} web-01`, where: name === "shop" ? [] : ["GitHub: Settings, Deploy keys, Add deploy key. Leave Allow write access off."] });
  const envs = new Map();
  const basic = new Map([["shopstaging", "admin"]]);
  const ENV = [
    'APP_NAME="Acme shop"', "APP_ENV=production", "APP_KEY=base64:2fLk9QmZ8yT1vXc4R7uJ0pNsWbE5hGdA3iKoYqVtMxU=", "APP_DEBUG=false", "APP_URL=https://shop.example.com", "",
    "# Database", "DB_CONNECTION=mariadb", "DB_HOST=127.0.0.1", "DB_PORT=3306", "DB_DATABASE=shop", "DB_USERNAME=shop", "DB_PASSWORD=J7rT2mQ9xW4v", "",
    "# Valkey of its own", "REDIS_HOST=127.0.0.1", "REDIS_PORT=6401", "REDIS_PASSWORD=pX3cK8nV5s", "CACHE_STORE=redis", "SESSION_DRIVER=redis", "QUEUE_CONNECTION=redis", "",
    "MAIL_MAILER=smtp", "MAIL_HOST=smtp.example.com", "MAIL_PORT=587", 'MAIL_FROM_NAME="${APP_NAME}"', "STRIPE_KEY=pk_live_0000", "STRIPE_SECRET=sk_example_1111", ...(shot.badEnv ? ["MAIL_PORT=465", "COMPANY=Acme Ltd", "this line is lost"] : []), "",
  ].join("\n");
  const redirectsOf = (name) => ({ app: name, redirect: one(name).redirect, redirects: one(name).redirects });
  const caches = new Map();
  const cacheOf = (name) => caches.get(name) ?? {
    app: name, supported: !one(name).node, kind: "fastcgi", enabled: name !== "shopstaging", active: name !== "shopstaging", ttl: "10m", size: "256m", storage: "disk", in_memory: false,
    memory: { tmpfs_mb: 320, ram_mb: 4096, share_percent: 25, limit_mb: 1024, others_mb: 64 }, clear_on_deploy: true, exclude: ["/cart*", "/checkout*"], exclude_max: 50, cookies: ["wmc_current_currency"], cookies_max: 20,
    params: [], params_max: 20, warm: true, warm_max: 30, files: 1284, bytes: 73400320, clear_command: `sudo /usr/local/bin/cipi-cache-clear ${name}`,
  };
  globalThis.__MOCK_APPS = { iso, one, old, change, run, job, fail, shot };

  Object.assign((globalThis.__MOCK_SERVER_API ??= {}), {
    "GET /apps": () => {
      if (shot.appsFail) throw fail(500, "server", "cipi app list exited with code 1.");
      return apps;
    },
    "GET /apps/:app": ({ params }) => one(params.app),
    "GET /deploys/last": () => (old(), deploys),
    "GET /dbs/engines": () => ({ local: true, default: "mariadb", engines: [
      { engine: "mariadb", server: "mariadb", label: "MariaDB", status: "running", port: 3306, default: true, version: "11.4" },
      { engine: "pgsql", server: "pgsql", label: "PostgreSQL", status: "running", port: 5432, default: false, version: "17" },
    ] }),
    "GET /php": () => ({ default: "8.5", installable: ["8.3", "8.4", "8.5", "8.6"], versions: [
      { version: "8.5", status: "installed", apps: 3, default: true }, { version: "8.4", status: "installed", apps: 5, default: false },
      { version: "8.2", status: "installed", apps: 1, default: false },
    ] }),
    "GET /node": () => [{ major: "24", version: "24.11.0", default: true, apps: ["docs", "orders"] }, { major: "22", version: "22.21.1", default: false, apps: ["web"] }],
    "POST /apps": ({ body }) => {
      if (apps.some((a) => a.domain === body.domain)) throw fail(409, "conflict", `Domain '${body.domain}' is already used by another app`);
      apps = [...apps, app(body.user, { domain: body.domain, repository: body.repository ?? "", env: body.env, php: body.php ?? null, custom: !!body.custom })];
      deploys[body.user] = null;
      return job([`Creating the user ${body.user}…`, "Creating the database…", "Writing the nginx site…", "Requesting the certificate…", "✓ App created"], {
        app: body.user, domain: body.domain, ssh: { user: body.user, password: "tR9wq-Lm2xZ-8vKpa" }, database: { user: body.user, password: "h7Yt2mQpX4sVb9" },
        deploy_key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGl4Zm9yIGV4YW1wbGUgb25seSBub3QgYSBrZXk newshop@cipi", webhook: `https://${body.domain}/cipi/webhook`, webhook_token: "9f2c41d7a86b",
      });
    },
    "PUT /apps/:app": ({ params, body }) => (change(params.app, body), job(["Changing the app…", "✓ App updated"])),
    "DELETE /apps/:app": ({ params }) => {
      one(params.app);
      apps = apps.filter((a) => a.app !== params.app);
      return job(["Removing the site…", "Removing the database…", "✓ App deleted"]);
    },
    "POST /apps/:app/suspend": ({ params }) => (change(params.app, { suspended: true }), job(["✓ App suspended"])),
    "POST /apps/:app/unsuspend": ({ params }) => (change(params.app, { suspended: false }), job(["✓ App resumed"])),
    "POST /apps/:app/deploy": ({ params }) => job([`Deploying ${params.app}`, "task deploy:update_code", "task deploy:vendors", "task artisan:migrate", "task deploy:publish", "✓ Release 215 is live"]),
    "GET /apps/:app/node": ({ params }) => {
      const a = one(params.app);
      return a.node ? { app: a.app, node: true, mode: a.node_mode, framework: a.framework, version: a.node_version, build: "npm run build", start: a.node_mode === "ssr" ? "npx next start -H 127.0.0.1" : null, output: a.node_mode === "ssr" ? null : "dist", health_path: "/" } : { app: a.app, node: false, version: a.node_version };
    },
    "GET /apps/:app/deploy/status": ({ params, query }) => {
      old();
      const state = (params.app === "shop" && shot.deploying) || "idle";
      const current = state === "idle" ? null : { trigger: "webhook", branch: "main", from_release: "214", started_at: iso(0, "11:02:28"), elapsed: state === "running" ? 52 : null, pids: [2201] };
      return {
        app: params.app, state, running: state === "running", phase: state === "running" ? "deploy" : null, queued: state === "queued", locked: state !== "idle",
        paused_commit: shot.paused ? "8d1f0c3be0a94c7e6a51d2b7c4a0e98f11223344" : null, current, last: deploys[params.app] ?? null, log: `/home/${params.app}/logs/deploy.log`,
        tail: query.tail ? ["===== deploy start app=shop trigger=webhook branch=main from-release=214 =====", "➤ Executing task deploy:update_code", "✔ Ok", "➤ Executing task deploy:vendors", "Installing dependencies from lock file", "  - Installing symfony/polyfill-php85 (v1.33.0)", "✔ Ok", "➤ Executing task cipi:node_build", "vite v7.1.3 building for production..."] : undefined,
      };
    },
    "POST /apps/:app/deploy/rollback": ({ params }) => job([`Rolling ${params.app} back`, "task rollback", "✓ Release 213 is live"]),
    "POST /apps/:app/deploy/unlock": () => job(["✓ Deploy unlocked"]),
    "POST /apps/:app/clone": ({ params, body }) => {
      apps = [...apps, { ...one(params.app), app: body.name, domain: body.domain, env: body.env, aliases: [] }];
      return job([`Copying ${params.app}`, "✓ App cloned"], { app: body.name, ssh: { user: body.name, password: "pQ7m-Xc3v-Lk29" } });
    },
    "GET /apps/:app/health": ({ params }) => (params.app === "shop" ? { enabled: true, url: "https://shop.example.com/up", expect: 200, state: "ok", failcount: 0 } : params.app === "docs" ? { enabled: true, url: "https://docs.example.com/", expect: 200, state: "fail", failcount: 4 } : { enabled: false, url: null, expect: null, state: null, failcount: 0 }),
    "PUT /apps/:app/health": ({ body }) => ({ enabled: true, url: body.url, expect: body.expect, state: null, failcount: 0 }),
    "POST /apps/:app/health/check": ({ params }) => ({ app: params.app, url: "", expect: 200, got: params.app === "docs" ? "502" : "200", ok: params.app !== "docs" }),
    "GET /apps/:app/status": ({ params }) => {
      old();
      const a = one(params.app);
      const good = params.app !== "shop";
      return {
        app: a.app, checked_at: iso(0, "11:02:50"),
        scheduler: good ? { enabled: false, state: "n/a" } : { enabled: true, state: "late", last_run: iso(0, "10:48:00"), last_exit: 0, age_seconds: 900 },
        processes: good ? [] : [{ name: "shop-worker-default_00", role: "worker", state: "RUNNING" }, { name: "shop-horizon", role: "horizon", state: "RUNNING" }, { name: "shop-octane", role: "octane", state: "RUNNING" }, { name: "shop-worker-mail_00", role: "worker", state: "FATAL" }],
        databases: good ? [] : [{ name: "shop", engine: "mariadb", bytes: 1482563584, tables: 86 }, { name: "shop_reports", engine: "pgsql", bytes: 94371840, tables: 12 }],
        valkey: good ? null : { target: "shared", port: 6379, used_memory: 48234496, maxmemory: 268435456, keys: 18423, reachable: true },
        checks: good ? [] : [{ level: "warn", check: "scheduler", message: "The scheduler has not run for 15 minutes." }, { level: "crit", check: "app_debug", message: "APP_DEBUG is true on a production app: an error page shows the code and the .env to whoever meets it." }, { level: "info", check: "queue", message: "QUEUE_CONNECTION is redis and Horizon runs the queues." }],
        summary: good ? { crit: 0, warn: 0 } : { crit: 1, warn: 1 },
      };
    },
    "GET /search": () => ({ installed: true, running: true, version: "1.12.0", apps: { shop: { uid: "x", prefix: "shop-" } } }),
    "POST /apps/:app/search/enable": ({ params }) => ({ app: params.app, enabled: true }),
    "POST /apps/:app/search/disable": ({ params }) => ({ app: params.app, enabled: false }),
    "GET /apps/:app/aliases": ({ params }) => one(params.app).aliases,
    "POST /apps/:app/aliases/:alias": ({ params }) => (change(params.app, { aliases: [...one(params.app).aliases, params.alias] }), job(["✓ Alias added"])),
    "DELETE /apps/:app/aliases/:alias": ({ params }) => (change(params.app, { aliases: one(params.app).aliases.filter((a) => a !== params.alias) }), job(["✓ Alias removed"])),
    "GET /apps/:app/www": ({ params }) => {
      const a = one(params.app);
      const apex = a.domain.replace(/^www\./, "");
      return { app: a.app, primary: a.domain, apex, www: `www.${apex}`, redirect: a.www_redirect };
    },
    "POST /apps/:app/www/force-to-root": ({ params }) => (change(params.app, { www_redirect: "to-root" }), job(["✓ Done"])),
    "POST /apps/:app/www/force-from-root": ({ params }) => (change(params.app, { www_redirect: "from-root" }), job(["✓ Done"])),
    "POST /apps/:app/www/clear": ({ params }) => (change(params.app, { www_redirect: null }), job(["✓ Done"])),
    "GET /apps/:app/ssl/custom": ({ params }) => (old(), params.app === "crm" ? { installed: true, active: true, names: ["crm.example.com"], issuer: "Example Corporate CA", self_signed: false, expires_at: "2026-12-14T23:59:59Z", days_left: 17, chain_length: 1 } : { installed: false, active: false }),
    "GET /ssl/dns": () => (shot.noDns ? [] : [{ account: "default", provider: "cloudflare", certificates: ["orders.example.com"] }]),
    "GET /apps/:app/redirects": ({ params }) => redirectsOf(params.app),
    "PUT /apps/:app/redirect": ({ params, body }) => (change(params.app, { redirect: { enabled: true, ...body } }), redirectsOf(params.app)),
    "POST /apps/:app/redirect/enable": ({ params }) => (change(params.app, { redirect: { ...one(params.app).redirect, enabled: true } }), redirectsOf(params.app)),
    "POST /apps/:app/redirect/disable": ({ params }) => (change(params.app, { redirect: { ...one(params.app).redirect, enabled: false } }), redirectsOf(params.app)),
    "DELETE /apps/:app/redirect": ({ params }) => (change(params.app, { redirect: null }), redirectsOf(params.app)),
    "POST /apps/:app/redirects": ({ params, body }) => (change(params.app, { redirects: [...one(params.app).redirects.filter((r) => r.from !== body.from), body] }), redirectsOf(params.app)),
    "DELETE /apps/:app/redirects": ({ params, body }) => (change(params.app, { redirects: one(params.app).redirects.filter((r) => r.from !== body.from) }), redirectsOf(params.app)),
    "GET /apps/:app/proxies": ({ params }) => ({ app: params.app, proxies: one(params.app).proxies }),
    "POST /apps/:app/proxies": ({ params, body }) => ({ app: params.app, proxies: change(params.app, { proxies: [...one(params.app).proxies.filter((r) => r.prefix !== body.prefix), body] }).proxies }),
    "DELETE /apps/:app/proxies": ({ params, body }) => ({ app: params.app, proxies: change(params.app, { proxies: one(params.app).proxies.filter((r) => r.prefix !== body.prefix) }).proxies }),
    "GET /apps/:app/nginx": ({ params }) => ({ app: params.app, config: params.app === "shop" ? 'client_max_body_size 512M;\n\nlocation ^~ /downloads/ {\n    add_header Cache-Control "public, max-age=31536000, immutable";\n}\n' : "", max_bytes: 32768, active: params.app === "shop", suspended: false }),
    "PUT /apps/:app/nginx": ({ params, body }) => {
      if (/include/.test(body.config)) throw fail(422, "invalid", "Refused.", { reasons: ["line 1: include is not allowed from the API"] });
      return { app: params.app, config: body.config, max_bytes: 32768, active: true };
    },
    "GET /apps/:app/cache": ({ params }) => cacheOf(params.app),
    "PUT /apps/:app/cache": ({ params, body }) => (caches.set(params.app, { ...cacheOf(params.app), ...body, active: body.enabled }), cacheOf(params.app)),
    "PUT /apps/:app/cache/exclude": ({ params, body }) => (caches.set(params.app, { ...cacheOf(params.app), ...body }), cacheOf(params.app)),
    "PUT /apps/:app/cache/cookies": ({ params, body }) => (caches.set(params.app, { ...cacheOf(params.app), ...body }), cacheOf(params.app)),
    "POST /apps/:app/cache/clear": ({ params }) => (caches.set(params.app, { ...cacheOf(params.app), files: 0, bytes: 0 }), { ...cacheOf(params.app), cleared: 128 }),
    "POST /apps/:app/cache/purge": ({ params, body }) => ({ app: params.app, purged: body.paths.length * 3 }),
    "GET /apps/:app/cache/object": ({ params }) => ({ supported: true, wordpress: params.app === "blog", enabled: params.app === "blog", memory: "64mb", config: { state: "on", conflict: null }, dropin: shot.dropin ?? "redis-cache", instance: "running", used_memory: "21.4M", keys: 5210, hit_ratio: 94.7 }),
    "PUT /apps/:app/cache/object": ({ body }) => ({ supported: true, wordpress: true, enabled: body.enabled, memory: body.memory ?? "64mb", config: { state: body.enabled ? "on" : "none" }, dropin: "none", instance: "running", keys: 0 }),
    "GET /valkey": () => ({ shared_port: 6379, apps: [{ app: "shop", uses: "own", port: 6401, instance: "running", memory: "46.2M", keys: 18423 }, { app: "shopstaging", uses: "shared" }], shared: ["shopstaging", "oldshop"], isolated: 1 }),
    "GET /apps/:app/octane": () => ({ php: "8.5", octane_php: shot.octane === "mismatch" ? "8.4.14" : "8.5.4", build: "1.14.0-php8.5.4-1a2b3c4d", frankenphp: "1.14.0", state: shot.octane ?? "ok", restart_pending: false, available_php: ["8.5", "8.4"], fix: shot.octane === "mismatch" ? { command: "cipi frankenphp php shop 8.5", why: "" } : null }),
    "GET /apps/:app/deploy/audit": ({ params }) => ({ app: params.app, records: deploysOf(params.app).map((d, i) => ({ seq: 40 + i, ts: at(-d.ago + d.took), app: params.app, event: d.event, release: d.release, commit: d.commit, subject: d.subject, origin: d.origin, trigger: d.trigger, operator: d.operator, ip: d.ip, claimed: d.claimed })) }),
    "GET /apps/:app/deploy/history": ({ params }) => ({ app: params.app, runs: deploysOf(params.app).toReversed().map((d) => ({ result: d.event === "failed" ? "failed" : "ok", kind: d.event === "rollback" ? "rollback" : "deploy", release: d.event === "failed" ? "41" : d.release, duration: d.took, trigger: d.trigger, branch: "main", finished_at: at(-d.ago + d.took) })) }),
    "GET /apps/:app/logs": ({ params, query }) => {
      if (query?.type !== "deploy") return { app: params.app, type: query?.type, files: [] };
      const lines = deploysOf(params.app).slice(-3).flatMap((d) => [
        `[${at(-d.ago)}] ===== deploy start  app=${params.app} trigger=${d.trigger} branch=main from-release=41 =====`, "task deploy:info", `info deploying main to ${params.app} (release ${d.release})`, "task deploy:update_code", "task deploy:vendors", "  - Installing laravel/framework (v12.40.2): Extracting archive", "task artisan:migrate", ...(d.event === "failed" ? ["  2026_11_20_091200_add_vat_id_to_customers ...... FAIL", "ERROR: SQLSTATE[42S21]: Column already exists: 1060 Duplicate column name 'vat_id'"] : ["  INFO  Nothing to migrate.", "task deploy:symlink", "✔ successfully deployed"]),
        `[${at(-d.ago + d.took)}] ===== deploy ${d.event === "rollback" ? "ROLLBACK " : ""}${d.event === "failed" ? "FAILED" : "OK"}  app=${params.app} release=${d.event === "failed" ? "41" : d.release} duration=${d.took}s exit=${d.event === "failed" ? 1 : 0} =====`,
      ]);
      if (shot.deploying) lines.push(`[${at(-41)}] ===== deploy start  app=${params.app} trigger=webhook branch=main from-release=42 =====`, "task deploy:info", "task deploy:update_code", "task deploy:vendors", "  - Installing symfony/http-kernel (v7.3.4): Extracting archive", "task npm:build", "vite v7.1.9 building for production...");
      return { app: params.app, type: "deploy", files: [{ path: `/home/${params.app}/logs/deploy.log`, total_lines: lines.length, page: 1, total_pages: 1, lines }] };
    },
    "GET /apps/:app/webhook": ({ params }) => hookOf(params.app),
    "PUT /apps/:app/webhook/auto": ({ params, body }) => (change(params.app, { webhook_auto: body.auto }), hookOf(params.app)),
    "POST /apps/:app/webhook/rotate": ({ params }) => ({ data: { ...hookOf(params.app), token: "whsec_4d8f1c0a72e9" }, message: "New secret", registered: params.app === "shop" }),
    "GET /apps/:app/deploy-key": ({ params }) => keyOf(params.app),
    "POST /apps/:app/deploy-key/regenerate": ({ params, body }) => {
      if (shot.keyRefused && !body.manual) throw fail(422, "invalid", "GitHub did not take the new key: the token has no access to the keys of this repository (403).", { forge_refused: [] });
      return { ...keyOf(params.app), registered: !body.manual, fingerprint: "SHA256:qWm2v0r8Yk1sT5uX7zB3cD9eF4gH6jK8lN0pR2tV4w", previous_fingerprint: keyOf(params.app).fingerprint, previous_removed: !body.manual, repository_access: body.manual ? "denied" : "ok" };
    },
    "GET /apps/:app/deploy-config": ({ params }) => {
      if (params.app === "docs") throw fail(503, "needs_newer_cipi", "This needs a newer Cipi on the server.");
      return { app: params.app, keep_releases: 5, build_timeout: 1800, step_timeout: 300, migrate: true, optimize: true, storage_link: true, queue_restart: true, horizon_terminate: true, predeploy_snapshot: false, node_build: "npm ci && npm run build", extra_artisan: ["scout:sync-index-settings"] };
    },
    "PUT /apps/:app/deploy-config": ({ params, body }) => ({ app: params.app, ...body }),
    "GET /apps/:app/env/raw": ({ params }) => {
      if (shot.oldServer) throw fail(501, "needs_newer_cipi", "This needs a newer Cipi on the server.");
      return { app: params.app, text: envs.get(params.app) ?? ENV.replace("shop", params.app) };
    },
    "PUT /apps/:app/env/raw": ({ params, body }) => (envs.set(params.app, body.text), { app: params.app, text: body.text }),
    "GET /apps/:app/env": ({ params }) => ({ app: params.app, vars: { APP_NAME: "Shop", APP_ENV: "production", APP_KEY: "base64:Zm9v", DB_PASSWORD: "x" } }),
    "PUT /apps/:app/env": ({ params, body }) => ({ app: params.app, vars: { APP_NAME: "Shop", ...body.set } }),
    "GET /apps/:app/previews": ({ params }) => (old(), { server_domain: shot.noDomain ? null : "web-01.example.com", previews: params.app !== "shop" ? [] : [
      { name: "shopcheckout", app: "shop", branch: "feature/checkout", domain: "shop-feature-checkout-k3x9q.web-01.example.com", url: "https://shop-feature-checkout-k3x9q.web-01.example.com", php: "8.5", created_at: iso(3), keep: false, auto: true, webhook: true, database: "shopcheckout" },
      { name: "shopvat", app: "shop", branch: "fix/vat-rounding", domain: "shop-fix-vat-rounding-p7d2m.web-01.example.com", url: "https://shop-fix-vat-rounding-p7d2m.web-01.example.com", php: "8.5", created_at: iso(9), keep: true, auto: false, webhook: true, database: "shopvat" },
      { name: "shopsearch", app: "shop", branch: "spike/search", domain: "shop-spike-search-a1b2c.web-01.example.com", url: "https://shop-spike-search-a1b2c.web-01.example.com", php: "8.5", created_at: iso(1), keep: false, auto: true, webhook: false, database: null },
    ] }),
    "POST /apps/:app/previews": ({ params, body }) => (/nope/.test(body.branch) ? (() => { throw fail(422, "validation", `Branch '${body.branch}' does not exist in the repository of ${params.app}.`); })() : job(["Creating the preview…", "Copying the database…", "✓ Preview ready"])),
    "PUT /previews/:name/keep": ({ params, body }) => ({ name: params.name, keep: body.keep }),
    "DELETE /previews/:name": () => job(["Deleting the preview…", "✓ Deleted"]),
    "GET /apps/:app/yml": ({ params }) => {
      old();
      if (params.app === "crm") return { env: "production", file: null, auto: false, valid: null, in_sync: null, errors: [], warnings: [], changes: [], blockers: [], notes: [] };
      if (params.app === "blog") return { env: "production", file: "cipi.yml", auto: false, valid: false, in_sync: null, errors: ["line 14: php.memory_limit: '512' is not a size such as 512M", "line 22: unknown key 'worker'"], warnings: [], changes: [], blockers: [], notes: [] };
      if (params.app === "orders") return { env: "production", file: "cipi-production.yml", auto: true, sudoers: false, valid: true, in_sync: true, errors: [], warnings: [], changes: [], blockers: [], notes: [] };
      return { env: "production", file: "cipi.yml", auto: false, valid: true, in_sync: false, errors: [], warnings: ["workers.default.timeout is longer than the 300 seconds a deploy waits for a worker to end."], blockers: shot.ymlBlocked ? ["store.example.com belongs to the app 'blog'."] : [], notes: ["Backups follow the schedule of the server: cipi.yml sets none."],
        changes: [{ kind: "alias-add", summary: "store.example.com" }, { kind: "ini", summary: "memory_limit 256M -> 512M" }, { kind: "worker-add", summary: "emails: 2 processes, tries 3" }, { kind: "limits", summary: "disk 10 GB" }] };
    },
    "POST /apps/:app/yml/apply": () => job(["Reading cipi.yml…", "✓ Applied 4 changes"], { outcome: "applied", applied: 4, failed: 0 }),
    "POST /apps/:app/yml/auto/enable": () => ({ auto: true, sudoers: true, file: "cipi.yml" }),
    "POST /apps/:app/yml/auto/disable": () => ({ auto: false, sudoers: true, file: "cipi.yml" }),
    "GET /apps/:app/auth": ({ params }) => {
      if (params.app === "crm") throw fail(404, "not_found", "auth.json not found");
      return { app: params.app, content: { "http-basic": { "nova.laravel.com": { username: "team@example.com", password: "not-a-real-key" } }, "github-oauth": { "github.com": "not-a-real-token" } } };
    },
    "POST /apps/:app/auth": ({ params }) => ({ app: params.app }),
    "PUT /apps/:app/auth": ({ params, body }) => ({ app: params.app, content: body }),
    "DELETE /apps/:app/auth": () => null,
    "POST /apps/:app/artisan": ({ body }) => /^migrate:status/.test(body.command)
      ? job(["", "  Migration name .................................................. Batch / Status  ", "  0001_01_01_000000_create_users_table ................................... [1] Ran  ", "  2025_03_02_101500_create_products_table ................................ [1] Ran  ", "  2026_11_20_083000_add_vat_to_orders_table .............................. Pending  ", ""])
      : job(["", "   ERROR  Command \"" + body.command + "\" is not defined.", ""], { error: null }, "failed"),
    "GET /apps/:app/run-commands": ({ params }) => (old(), { app: params.app, type: "laravel", commands: ["composer", "du", "git", "grep", "head", "ls", "node", "npm", "npx", "php", "pnpm", "tail", "wp", "yarn"], suggested: [], notes: ["No shell: no pipes, no redirects, no quotes."] }),
    "GET /run-commands": () => ({ commands: ["composer", "git", "ls", "npm", "php"], notes: [] }),
    "POST /apps/:app/run": ({ body }) => job([`$ ${body.command}`, "total 48", "drwxr-xr-x 12 shop shop 4096 app", "-rw-r--r--  1 shop shop 1712 artisan", "-rw-r--r--  1 shop shop 2411 composer.json"]),
    "GET /apps/:app/basicauth": ({ params }) => ({ enabled: basic.has(params.app), users: basic.has(params.app) ? [basic.get(params.app)] : [], agent: shot.oldServer ? undefined : { mode: "public", public: true, prefix: "/cipi/" } }),
    "POST /apps/:app/basicauth/enable": ({ params, body }) => (basic.set(params.app, body.user), { enabled: true, user: body.user, ...(body.password ? {} : { password: "made-up-pass-1234" }) }),
    "POST /apps/:app/basicauth/disable": ({ params }) => (basic.delete(params.app), { enabled: false }),
    "PUT /apps/:app/basicauth/agent": ({ body }) => ({ mode: body.mode, public: body.mode === "public", prefix: "/cipi/" }),
    "GET /apps/:app/disable-functions": ({ params }) => (old(), { php: "8.5", functions: params.app === "blog" ? ["exec", "passthru", "shell_exec", "system"] : [], suggested: ["exec", "passthru", "shell_exec", "system", "proc_open", "popen"] }),
    "GET /apps/:app/ini": (call) => {
      const all = globalThis.__MOCK_SERVER_API["GET /php/ini"]({ ...call, params: {} });
      return { ...all, scope: "app", app: call.params.app, fpm: call.params.app !== "shop", settings: all.settings.map((s) => ({ ...s, set: s.key === "memory_limit", server_value: s.value, ...(s.key === "memory_limit" ? { value: "512M", source: "app" } : {}) })) };
    },
    "GET /dbs": () => shot.noDbs ? [] : [
      { engine: "mariadb", name: "shop", user: "shop", size: "842.17 MB", app: "shop", link: "own" },
      { engine: "mariadb", name: "shopstaging", user: "shopstaging", size: "120.40 MB", app: "shopstaging", link: "own" },
      { engine: "mariadb", name: "blog", user: "blog", size: "96.40 MB", app: "blog", link: "linked" },
      { engine: "mariadb", name: "analytics", user: "stats", size: "1.93 GB", app: null, link: null },
      { engine: "pgsql", name: "shop_reports", user: "reports", size: "64.10 MB", app: "shop", link: "namespace" },
      { engine: "pgsql", name: "crm", user: "crm", size: "1.12 GB", app: "crm", link: "linked" },
      { engine: "pgsql", name: "orders", user: "orders", size: "311.52 MB", app: "orders", link: "linked" },
    ].map((db) => (shot.oldServer ? { engine: db.engine, name: db.name, user: db.user, size: db.size } : db)),
    "GET /dbs/uploads/limits": () => (old(), { max_size: 2147483648, chunk_size: 8388608, extensions: ["sql", "sql.gz"] }),
    "POST /dbs": ({ body }) => job([`Creating ${body.name}…`, "✓ Database ready"], { database: body.name, username: body.name, password: "made-up-pass-1234", engine: body.engine }),
    "POST /dbs/:name/backup": ({ params }) => job(["Dumping…", "✓ Done"], { file: `/home/cipi/backups/${params.name}_2026-11-27_110320.sql.gz` }),
    "POST /dbs/:name/restore": () => job(["Reading the dump…", "✓ Restored"]),
    "POST /dbs/:name/password": ({ params }) => job(["✓ Password changed"], { database: params.name, username: params.name, password: "made-up-pass-5678" }),
    "POST /dbs/:name/link": ({ params, body }) => ({ database: params.name, app: body.app, linked: true }),
    "DELETE /dbs/:name/link": ({ params }) => ({ database: params.name, app: null, linked: false }),
  });
  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    servers_dump_info: ({ path }) => ({ path, name: path.split("/").pop(), size: 356515840 }),
    servers_upload_dump: ({ upload }) => shot.uploading ? new Promise(() => globalThis.__MOCK_EMIT?.("servers-upload-progress", { upload, sent: 121634816, total: 356515840 })) : "0f0e0d0c-0b0a-4908-8706-050403020100",
    servers_cancel_upload: () => null,
  };
})();
