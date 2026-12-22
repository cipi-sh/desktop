/* The apps and the databases of the servers of servers.js. `__SHOT` options:
 * `noApps`, `appsFail`, `deploying` (running | queued | interrupted), `oldServer`
 * (one that lacks what came later), `keepJobs`. */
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
    app("shop", { aliases: ["www.shop.example.com", "store.example.com"], domain: "shop.example.com", php: "8.5", octane: "frankenphp", octane_port: 9001, databases: [{ name: "shop_reports", engine: "pgsql" }], shared_dirs: ["public/uploads"], horizon: true }),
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
        app: body.user, domain: body.domain, ssh_user: body.user, ssh_password: "tR9wq-Lm2xZ-8vKpa", db_name: body.user, db_user: body.user, db_password: "h7Yt2mQpX4sVb9",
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
  });
})();
