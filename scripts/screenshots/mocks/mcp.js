/*
 * Fixtures for the MCP servers: see ../mock.js. What is added, tried or turned
 * off stays so until the page is loaded again.
 */
(() => {
  const NOW = Date.now();
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const fail = (code, message) => {
    throw { code, message };
  };
  const tool = (name, about, looks = false) => ({ name, about, looks });
  const OFFERS = {
    sentry: [tool("search_issues", "Finds issues in the projects you can see", true), tool("get_issue", "Reads an issue with its stack trace", true), tool("find_releases", "Lists the releases of a project", true), tool("update_issue", "Changes the state or the owner of an issue"), tool("analyze_issue", "Looks for the cause of an issue", true)],
    context7: [tool("resolve-library-id", "Finds a library by its name", true), tool("query-docs", "Reads the documentation of a library", true)],
    playwright: ["navigate", "click", "type", "fill_form", "press_key", "select_option", "hover", "drag", "file_upload", "wait_for", "evaluate", "close", "resize", "tabs"].map((n) => tool(`browser_${n}`, "")).concat(["snapshot", "take_screenshot", "console_messages", "network_requests"].map((n) => tool(`browser_${n}`, "", true))),
    "laravel-boost": [tool("application-info", "Versions of PHP, Laravel and the packages", true), tool("database-schema", "The tables and their columns", true), tool("database-query", "Runs a query that only reads", true), tool("last-error", "The last error in the logs", true), tool("read-log-entries", "The last lines of the logs", true), tool("search-docs", "Searches the docs of the versions in use", true), tool("tinker", "Runs PHP in the application")],
    warehouse: [tool("find_order", "Finds an order by its number", true), tool("stock_of", "How many of a product are left", true), tool("hold_order", "Stops an order from being shipped")],
  };
  const offer = (name) => ({ title: name, version: "1.4.0", tools: OFFERS[name] ?? [tool("search", "Searches", true), tool("read", "Reads one", true), tool("write", "Writes one")] });
  const address = (name, url, more = {}) => ({ name, kind: "address", url, headers: [], ...more });
  const command = (name, line, more = {}) => ({ name, kind: "command", command: line[0], args: line.slice(1), env: [], ...more });

  let n = 0;
  const keep = (draft, from, more = {}) => ({
    id: more.file ? `file:${draft.name}` : `s${(n += 1)}`, on: true, free: false, given: [], signed: false, offer: undefined, tried: undefined, bundle: false,
    from, file: null, fields: [], missing: [], written: null, allowed: true, hidden: false, ...draft, ...more,
  });
  const tried = (name) => ({ offer: offer(name), tried: NOW - 3 * 3_600_000 });
  const everywhere = [
    keep(address("sentry", "https://mcp.sentry.dev/mcp"), "everywhere", { signed: true, ...tried("sentry") }),
    keep(address("context7", "https://mcp.context7.com/mcp"), "everywhere", { free: true, ...tried("context7") }),
    keep(command("playwright", ["npx", "-y", "@playwright/mcp@latest"]), "everywhere", tried("playwright")),
  ];
  const WAREHOUSE = { name: "WAREHOUSE_TOKEN", value: "", secret: true };
  const projects = new Map([
    ["crm", [
      keep(command("warehouse", ["node", "/Users/dev/mcp/warehouse/index.js"], { env: [WAREHOUSE] }), "project", { given: ["WAREHOUSE_TOKEN"], fields: [WAREHOUSE], ...tried("warehouse") }),
      keep(command("laravel-boost", ["php", "artisan", "boost:mcp"]), "file", { file: ".mcp.json", written: "b1", ...tried("laravel-boost") }),
    ]],
    ["portal", [keep(command("calendar", ["npx", "-y", "calendar-mcp", "--room", "${ROOM}"]), "file", { file: ".mcp.json", written: "c1", allowed: false, on: false, fields: [{ name: "ROOM", value: "", secret: false }] })]],
  ]);
  const off = new Map([["crm", new Set([everywhere[2].id])]]);
  const own = (site) => projects.get(site) ?? projects.set(site, []).get(site);
  const offIn = (site) => off.get(site) ?? off.set(site, new Set()).get(site);
  const list = (site) => {
    if (!site) return everywhere;
    const mine = own(site);
    return [...mine, ...everywhere.map((s) => ({ ...s, on: s.on && !offIn(site).has(s.id), hidden: mine.some((m) => m.name === s.name && m.allowed) }))];
  };
  const find = (site, id) => (site && own(site).find((s) => s.id === id)) || everywhere.find((s) => s.id === id) || fail("not_found", "This server is not there any more.");
  const drop = (site, id) => {
    const from = site && own(site).some((s) => s.id === id) ? own(site) : everywhere;
    from.splice(from.findIndex((s) => s.id === id), 1);
  };
  const nameOf = (text) => text.replace(/^@/, "").split(/[/@ ]/).filter((w) => !/^(mcp|server|latest|www|com|sh|dev|http|https:)?$/.test(w))[0]?.replace(/^(mcp|www|api)\./, "").split(".")[0] || "server";
  const read = (text) => {
    const said = text.trim();
    if (/^\{/.test(said)) {
      let all;
      try {
        all = JSON.parse(said);
      } catch {
        fail("invalid", "This JSON is not complete.");
      }
      return Object.entries(all.mcpServers ?? all.servers ?? all).map(([name, s]) =>
        s.url ? address(name, s.url, { headers: Object.entries(s.headers ?? {}).map(([h, value]) => ({ name: h, value, secret: true })) })
          : command(name, [s.command, ...(s.args ?? [])], { env: Object.entries(s.env ?? {}).map(([v, value]) => ({ name: v, value, secret: /key|token|secret|pass/i.test(v) })) }));
    }
    if (/^https?:\/\//.test(said)) return [address(nameOf(new URL(said).hostname), said)];
    if (!/\s/.test(said)) return fail("invalid", "Paste an address, a command, or JSON.");
    const words = said.split(/\s+/);
    return [command(nameOf(words.find((w, i) => i > 0 && !w.startsWith("-")) ?? words[0]), words)];
  };
  const SIGN = /sentry|linear|notion|atlassian|nightwatch|gitlab|cloudflare|vercel|supabase|neon|stripe/;

  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    mcp_list: async ({ site }) => (await wait(60), structuredClone({ servers: list(site), trouble: null })),
    mcp_read: async ({ text }) => (await wait(40), read(text)),
    mcp_choose: ({ whole }) => ({ name: whole ? "stock-levels" : "stock.py", servers: [whole ? command("stock-levels", ["node", "/Users/dev/mcp/stock-levels/dist/index.js"]) : command("stock", ["python3", "/Users/dev/mcp/stock.py"])], bundle: null }),
    mcp_save: async ({ site, server }) => {
      const { id, free, bundle, ...draft } = JSON.parse(JSON.stringify(server));
      await wait(120);
      const fields = draft.headers ?? draft.env;
      if (list(site).some((s) => s.id !== id && s.name === draft.name && s.from === (site ? "project" : "everywhere"))) fail("taken", `There is a server called ${draft.name} already.`);
      const was = id ? find(site, id) : null;
      const given = fields.filter((f) => f.value || was?.given.includes(f.name)).map((f) => f.name);
      const now = { fields: fields.map((f) => ({ ...f, value: f.secret ? "" : f.value })), given, missing: fields.filter((f) => !f.optional && !given.includes(f.name)).map((f) => f.name), free, bundle: !!bundle };
      if (was) return Object.assign(was, draft, now, { offer: undefined, tried: undefined }).id;
      const made = keep(draft, site ? "project" : "everywhere", now);
      (site ? own(site) : everywhere).push(made);
      return made.id;
    },
    mcp_remove: ({ site, id }) => drop(site, id),
    mcp_turn: ({ site, id, on }) => {
      const s = find(site, id);
      if (site && s.from === "everywhere") offIn(site)[on ? "delete" : "add"](id);
      else s.on = on;
    },
    mcp_free: ({ site, id, free }) => void (find(site, id).free = free),
    mcp_allow: ({ site, id, values }) => void Object.assign(find(site, id), { allowed: true, on: true, given: Object.keys(values) }),
    mcp_move: ({ site, id, to }) => {
      const s = find(site, id);
      drop(site, id);
      Object.assign(s, { from: to, file: to === "file" ? ".mcp.json" : null, id: to === "file" ? `file:${s.name}` : `s${(n += 1)}` });
      (to === "everywhere" ? everywhere : own(site)).push(s);
      return s.id;
    },
    mcp_try: async ({ site, id }) => {
      const s = find(site, id);
      await wait(700);
      if (s.kind === "address" && SIGN.test(s.url) && !s.signed) fail("sign_in", "It wants you to sign in.");
      if (/broken|fail/.test(s.name)) fail("failed", "It stopped as soon as it started.\nError: Cannot find module './server.js'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1401:15)");
      return Object.assign(s, { offer: offer(s.name), tried: Date.now() }).offer;
    },
    mcp_sign: async ({ site, id, page }) => {
      await wait(300);
      page.onmessage("about:blank");
      await wait(1600);
      find(site, id).signed = true;
    },
    mcp_sign_stop: () => null,
    mcp_sign_out: ({ site, id }) => void Object.assign(find(site, id), { signed: false, offer: undefined }),
    mcp_around: ({ site }) => ({
      others: [
        { program: "Claude Code", name: "linear", what: "https://mcp.linear.app/mcp", here: false },
        { program: "Cursor", name: "postgres", what: "npx -y postgres-mcp", here: false },
        { program: "Claude Desktop", name: "context7", what: "https://mcp.context7.com/mcp", here: true },
      ].map((f) => ({ ...f, here: f.here || list(site).some((s) => s.name === f.name) })),
      project: site === "portal" ? [{ ...command("laravel-boost", ["php", "artisan", "boost:mcp"]), place: "Laravel Boost" }] : [],
    }),
    mcp_import: async ({ site, chosen }) => {
      await wait(200);
      for (const c of chosen) (site ? own(site) : everywhere).push(keep(c.name === "linear" ? address("linear", "https://mcp.linear.app/mcp") : command(c.name, ["npx", "-y", "postgres-mcp"]), site ? "project" : "everywhere"));
      return chosen.length;
    },
  };
})();
