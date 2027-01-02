/* Fixtures for the Servers area: see ../mock.js. Three fictional servers.
 *
 * What their API answers is in `__MOCK_SERVER_API`, by "METHOD /path" with
 * `:name` for a segment. A handler gets `{ server, params, query, body }` and
 * returns the `data` (or a whole reply, with its `meta`), or throws `fail(status, code, message, errors)`. A change
 * without a handler starts a job that ends by itself. Other files add theirs:
 *   Object.assign((globalThis.__MOCK_SERVER_API ??= {}), { "GET /apps": () => [...] })
 */
(() => {
  const shot = globalThis.__SHOT || {};
  const NOW = Math.floor(new Date(2026, 10, 27, 11, 3).getTime() / 1000);
  const server = (id, name, extra = {}) => ({
    id, name, url: `https://${name}.example.com`, production: false, paused: false, from_cli: false, ip: null, hostname: name,
    cipi: "6.1.0", access_client_id: null, last_seen: NOW - 40, last_error: null, ...extra,
  });
  const DOWN = "staging.example.com does not answer. Check that the server is on and that its API is reachable from here.";
  let servers = shot.servers ?? [
    server("a1b2c3d4e5", "web-01", { production: true, ip: "203.0.113.10", from_cli: true }),
    server("b2c3d4e5f6", "web-02", { production: true, ip: "198.51.100.42" }),
    server("c3d4e5f6a7", "staging", { ip: "198.51.100.7", cipi: "5.42.1", last_seen: NOW - 7200, last_error: DOWN }),
  ];
  globalThis.__MOCK_SERVERS = servers;
  const api = (globalThis.__MOCK_SERVER_API ??= {});
  const fail = (status, code, message, errors = {}) => ({ code, message, status, errors });
  globalThis.__MOCK_SERVER_FAIL = fail;

  const jobs = new Map();
  let nextJob = 4210;
  /** A job that prints a line at each question and ends after them. */
  const startJob = (lines = ["Working…", "✓ Done"], result = null, status = "completed") => {
    const id = String((nextJob += 1));
    jobs.set(id, { lines, result, status, asked: 0 });
    return { job_id: id, status: "pending", message: "Started." };
  };
  globalThis.__MOCK_SERVER_JOB = startJob;
  api["GET /jobs/:id"] = ({ params }) => {
    const job = jobs.get(params.id);
    if (!job) throw fail(404, "not_found", "No such job.");
    job.asked += 1;
    const ended = job.asked > job.lines.length && !shot.keepJobs;
    return { id: params.id, status: ended ? job.status : "running", output: job.lines.slice(0, job.asked).join("\n"), exit_code: ended ? Number(job.status === "failed") : null, result: ended ? job.result : null };
  };

  const find = (method, path) => {
    const parts = path.split("/");
    for (const [key, handler] of Object.entries(api)) {
      const [m, pattern] = key.split(" ");
      const wanted = pattern.split("/");
      if (m !== method || wanted.length !== parts.length) continue;
      const params = {};
      if (wanted.every((w, i) => (w.startsWith(":") ? ((params[w.slice(1)] = decodeURIComponent(parts[i])), true) : w === parts[i]))) return { handler, params };
    }
    return null;
  };

  const trail = api["GET /audit-log"];
  api["GET /audit-log"] = (call) => {
    const { query } = call;
    const old = call.server.name !== "web-01";
    const data = trail(call).filter((r) => (!query.source || query.source === "all" || r.source === query.source) && !(old && r.source === "server") && (!query.event || (r.event ?? "cli.action") === query.event) && (!query.app || r.app === query.app));
    const sources = { api: { available: true }, server: old ? { available: false, reason: "The server's own trail needs Cipi 6.1.0." } : { available: true } };
    return { data, meta: { total: data.length * 3, per_page: 50, page: Number(query.page ?? 1), days: Number(query.days ?? 30), truncated: null, sources } };
  };

  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    secret_store: () => "keychain",
    servers_list: () => servers,
    servers_test: () => ({ data: { hostname: "web-03", system: { cipi: "6.1.0" } } }),
    servers_importable: () => [
      { name: "client-a", url: "https://panel.client-a.example", problem: null },
      { name: "old.box", url: "https://old.example.com", problem: "Its name has characters the app cannot use. Rename it in cipi-cli." },
    ],
    servers_request: ({ server: id, method, path, query, body }) => {
      const at = servers.find((s) => s.id === id);
      if (at?.last_error) throw fail(null, "unreachable", at.last_error);
      const found = find(method, path);
      if (found) {
        const data = found.handler({ server: at, params: found.params, query: query ?? {}, body: body ?? {} });
        return data && typeof data === "object" && ("job_id" in data || "meta" in data) ? data : { data };
      }
      console.debug(`unmocked: ${method} ${path} ${JSON.stringify(query ?? body ?? {})}`);
      if (method === "GET") throw fail(404, "needs_newer_cipi", "This server's Cipi does not have this yet.");
      return startJob();
    },
  };
})();
