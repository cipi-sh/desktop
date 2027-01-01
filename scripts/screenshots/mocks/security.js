/*
 * Fixtures for the Security area: see ../mock.js. `security: "new"` is before
 * anything was looked at, `"running"` in the middle of a scan.
 */
(() => {
  const shot = { ...Object.fromEntries(new URLSearchParams(location.search)), ...globalThis.__SHOT };
  const now = Math.floor(Date.now() / 1000);
  const ago = (hours) => Math.round(now - hours * 3600);
  let last = 0;
  const finding = (rule, source, stage, severity, title, more = {}) => ({ id: `f${++last}`, rule, source, stage, severity, online: false, title, detail: null, place: null, package: null, more: [], link: null, since: ago(200), seen: true, ignored: null, ...more });
  const at = (path, line = null) => ({ place: { path, line } });
  const pack = (ecosystem, name, version, fixed, dev = false) => ({ package: { ecosystem, name, version, fixed, dev } });
  const stages = (looked, problem = {}) => ["dependencies", "secrets", "settings", "code", "exposure"].map((stage) => ({ stage, state: problem[stage] ? "partial" : "done", took: 900, looked: looked[stage] ?? null, problem: problem[stage] ?? null }));

  const debug = () => [
    finding("env/debug", "cipi", "settings", "high", "Errors show the code and the settings", { online: true, detail: "APP_DEBUG=true", ...at(".env") }),
    finding("env/cookie", "cipi", "settings", "low", "The session cookie also travels over plain HTTP", { online: true, detail: "SESSION_SECURE_COOKIE is not true", ...at(".env") }),
  ];
  const reports = {
    crm: {
      site: "crm", started: ago(0.35), ended: ago(0.34), cause: "change", checkpoint: "1.3.1",
      stages: stages({ dependencies: "148 packages", code: "31 checks of Checkpoint 1.3.1", exposure: "crm.test, crm.example.com" }),
      findings: [
        finding("checkpoint/sql", "checkpoint", "code", "high", "SQL put together from a variable", { ...at("app/Http/Controllers/ReportController.php", 42), detail: "DB::select(\"select * from orders where status = '{$request->status}'\");", seen: false, since: ago(0.34) }),
        finding("package", "osv", "dependencies", "high", "league/commonmark has 2 known vulnerabilities", { ...pack("Packagist", "league/commonmark", "2.5.3", "2.7.0"), detail: "XSS vulnerability in the Attributes extension", more: ["CVE-2025-46734: XSS vulnerability in the Attributes extension", "GHSA-c2pc-g5qf-rfrf: Quadratic complexity bugs may lead to a denial of service"], link: "https://osv.dev/vulnerability/GHSA-3527-qv2q-pfvx", seen: false, since: ago(0.34) }),
        finding("headers", "cipi", "exposure", "low", "Headers that protect who visits are missing", { more: ["Content-Security-Policy: a script that gets in can do anything", "Referrer-Policy: other sites may read the addresses people come from"] }),
        finding("package", "osv", "dependencies", "medium", "vite has a known vulnerability", { ...pack("npm", "vite", "5.4.8", "5.4.19", true), detail: "Files outside the project can be read while the development server runs", more: ["CVE-2025-46565: server.fs.deny bypassed with /."], link: "https://osv.dev/vulnerability/GHSA-859w-5945-r5v3" }),
        finding("checkpoint/xss", "checkpoint", "code", "medium", "Text shown without being escaped", { ...at("resources/views/customers/show.blade.php", 18), detail: "{!! $customer->notes !!}" }),
        finding("checkpoint/debug", "checkpoint", "code", "low", "A debug call left in the code", { ...at("app/Jobs/SendInvoice.php", 27), detail: "dump($invoice);" }),
        finding("checkpoint/autoload", "checkpoint", "dependencies", "low", "Packages that run code at every request", { more: ["laravel/prompts — autoload.files: src/helpers.php", "nunomaduro/termwind — autoload.files: src/Functions.php"], ignored: { at: ago(160), why: "I know, and it is fine" } }),
        ...debug(),
      ],
      solved: [{ title: "guzzlehttp/psr7 has a known vulnerability", about: "guzzlehttp/psr7", severity: "medium", at: ago(75) }, { title: "A secret written in the code", about: "config/services.php", severity: "high", at: ago(120) }],
    },
    blog: {
      site: "blog", started: ago(2.1), ended: ago(2), cause: "time", checkpoint: null,
      stages: stages({ dependencies: "9 plugins and themes", exposure: "blog.test" }),
      findings: [
        finding("wp/closed", "wordpress", "dependencies", "critical", "Display Widgets was taken down for a security problem", { ...pack("plugin", "display-widgets", "2.7.1", null), ...at("wp-content/plugins/display-widgets"), detail: "This plugin has been closed as of January 30, 2021 and is not available for download. This closure is permanent. Reason: Security Issue.", link: "https://wordpress.org/plugins/display-widgets/" }),
        finding("wp/hole", "wordpress", "dependencies", "high", "An update of Contact Form 7 fixes a security problem", { ...pack("plugin", "contact-form-7", "5.9.4", "6.1.1"), ...at("wp-content/plugins/contact-form-7"), detail: "Fixed: an open redirect after the form is sent (CVE-2024-4704)", link: "https://wordpress.org/plugins/contact-form-7/" }),
        finding("wp/update", "wordpress", "dependencies", "low", "Yoast SEO has an update", { ...pack("plugin", "wordpress-seo", "23.1", "26.3"), ...at("wp-content/plugins/wordpress-seo") }),
        finding("wp/debug", "cipi", "settings", "medium", "Errors are shown to who visits", { online: true, detail: "WP_DEBUG is true, and WP_DEBUG_DISPLAY is not false", ...at("wp-config.php") }),
      ],
      solved: [],
    },
    marketing: { site: "marketing", started: ago(1.1), ended: ago(1), cause: "time", checkpoint: null, stages: stages({ dependencies: "6 plugins and themes", exposure: "marketing.test" }), findings: [finding("wp/edit", "cipi", "settings", "low", "Whoever gets into the dashboard can change the code", { online: true, detail: "DISALLOW_FILE_EDIT is not true", ...at("wp-config.php") })], solved: [] },
    invoicing: {
      site: "invoicing", started: ago(4.1), ended: ago(4), cause: "time", checkpoint: null,
      stages: stages({ dependencies: "97 packages", exposure: "invoicing.test" }, { code: "Checkpoint needs the packages of the site: run composer install, then look again." }),
      findings: [finding("secret", "cipi", "secrets", "high", "A Stripe live key written in a file", { ...at("resources/js/checkout.js", 7), detail: 'const stripe = Stripe("sk_l••••••");' }), finding("checkpoint/gitignore", "checkpoint", "secrets", "low", "Files Git should be told to ignore", { more: ['"*.pem" is not listed in .gitignore.'] })],
      solved: [],
    },
  };
  const state = { watch: { on: true, every: 6, changes: true, tell: true, skip: [], addresses: { crm: "https://crm.example.com" } }, reports, running: null, queue: [] };
  if (shot.security === "new") Object.assign(state, { watch: { ...state.watch, on: false, addresses: {} }, reports: {} });
  if (shot.security === "running") {
    state.running = { site: "crm", cause: "asked", started: now, stage: "code", note: "SQL Injection Risks", done: reports.crm.stages.slice(0, 3) };
    state.queue = ["blog", "legacy-app"];
  }

  const emit = (event, payload = null) => globalThis.__EMIT?.(event, payload);
  const wait = (time) => new Promise((done) => setTimeout(done, time));
  const NOTES = { dependencies: ["osv.dev"], secrets: [], settings: [], code: ["Hardcoded Secrets", "SQL Injection Risks", "XSS (Cross-Site Scripting) Risks"], exposure: ["the site"] };
  let going = false;
  async function work() {
    if (going) return;
    going = true;
    while (state.queue.length) {
      const site = state.queue.shift();
      state.running = { site, cause: "asked", started: now, stage: "dependencies", note: null, done: [] };
      emit("security-changed");
      for (const stage of Object.keys(NOTES)) {
        for (const note of [null, ...NOTES[stage]]) {
          if (!state.running) break;
          state.running = { ...state.running, stage, note };
          emit("security-progress", state.running);
          await wait(180);
        }
        if (state.running) state.running = { ...state.running, done: [...state.running.done, { stage, state: "done", took: 300, looked: null, problem: null }] };
      }
      const was = state.reports[site] ?? { site, findings: [], solved: [], checkpoint: null, stages: stages({ exposure: `${site}.test` }) };
      if (state.running) state.reports[site] = { ...was, started: Math.floor(Date.now() / 1000), ended: Math.floor(Date.now() / 1000), cause: "asked" };
      state.running = null;
      emit("security-changed");
    }
    going = false;
  }
  const touch = (site, each) => {
    for (const f of state.reports[site]?.findings ?? []) each(f);
    emit("security-changed");
    return null;
  };
  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    security_state: () => structuredClone({ ...state, reports: Object.values(state.reports), now }),
    security_scan: ({ sites }) => {
      state.queue.push(...sites.filter((s) => !state.queue.includes(s)));
      emit("security-changed");
      void work();
      return null;
    },
    security_stop: () => {
      Object.assign(state, { queue: [], running: null });
      emit("security-changed");
      return null;
    },
    security_watch: ({ watch }) => {
      state.watch = watch;
      emit("security-changed");
      return null;
    },
    security_ignore: ({ site, ids, why }) => touch(site, (f) => ids.includes(f.id) && (f.ignored = why === null ? null : { at: Math.floor(Date.now() / 1000), why })),
    security_seen: ({ site }) => touch(site, (f) => (f.seen = true)),
  };
})();
