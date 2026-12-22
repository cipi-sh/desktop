/*
 * Fixtures for the Providers page: see ../mock.js. Accounts, records and the
 * power of a machine change, so the pages can be tried in a browser.
 * `__SHOT.providers` picks a variant: "empty", "no-php", "not-bundled",
 * "offline" (no provider answers).
 */
(() => {
  const shot = globalThis.__SHOT || {};
  const NOW = Math.floor(new Date(2026, 10, 27, 11, 3, 20).getTime() / 1000);
  const [MINUTE, HOUR, DAY] = [60, 3600, 86400];
  const { catalog: slimCatalog, sections: slimSections } = globalThis.__PROVIDERS_PACKAGE;
  const fail = (code, message) => {
    throw { code, message };
  };
  const slow = (answer, ms = 250) => new Promise((resolve) => setTimeout(() => resolve(answer), ms));

  /* The package file leaves out what is empty; the app always sends it. */
  const field = (f) => ({ required: false, secret: false, default: null, help: null, placeholder: null, options: null, dynamic_options: false, ...f });
  const action = (a) => ({ confirm: null, danger: false, primary: false, opens: null, ...a, fields: (a.fields ?? []).map(field) });
  const section = (s) => ({
    description: null, group: null, parent: null, parent_label: null, columns: [], ...s,
    actions: (s.actions ?? []).map(action), toolbar: (s.toolbar ?? []).map(action), filters: (s.filters ?? []).map(field),
  });
  const catalog = slimCatalog.map((c) => ({ also_in: {}, instructions: [], ...c, fields: c.fields.map(field) }));
  const sections = Object.fromEntries(Object.entries(slimSections).map(([key, all]) => [key, all.map(section)]));

  const account = (id, connector, name, status, more = {}) => ({ id, connector, name, status, healthy: true, checked_at: NOW - 3 * MINUTE, ...more });
  let accounts = shot.providers === "empty" ? [] : [
    account("a1b2c3d4e5f60718", "aws", "Acme production", "ok · 123456789012 · eu-west-1"),
    account("b2c3d4e5f6071829", "backblaze", "Backups", "ok · eu-central-003", { checked_at: NOW - 2 * DAY }),
    account("c3d4e5f60718293a", "cloudflare", "Acme", "ok · 4 zones", { checked_at: NOW - 41 * MINUTE }),
    account("d4e5f60718293a4b", "cloudflare", "Client zones", "Cloudflare: Invalid API Token (code 1000)", { healthy: false, checked_at: NOW - 6 * HOUR }),
    account("e5f60718293a4b5c", "hackly", "Hackly", "ok · alex@example.com", { checked_at: NOW - 26 * MINUTE }),
    account("f60718293a4b5c6d", "hetzner", "Hetzner", "ok · 5 servers"),
  ];

  const ago = (seconds) => {
    const [n, word] = seconds < HOUR ? [seconds / MINUTE, "minute"] : seconds < DAY ? [seconds / HOUR, "hour"] : seconds < 60 * DAY ? [seconds / DAY, "day"] : [seconds / (30 * DAY), "month"];
    return `${Math.floor(n)} ${word}${Math.floor(n) === 1 ? "" : "s"} ago`;
  };
  const cell = (format, value, color) => {
    if (value === undefined || value === null) return { text: "", color: "gray", href: null };
    if (format === "date") return { text: ago(value), color: "gray", href: null, title: new Date((NOW - value) * 1000).toISOString() };
    if (format === "bool") return { text: value ? "yes" : "no", color: value ? "green" : "gray", href: null };
    return { text: String(value), color: color ?? "gray", href: null };
  };
  const COLORS = { running: "green", active: "green", available: "green", healthy: "green", verified: "green", completed: "green", success: "green", off: "red", stopped: "red", down: "red", failed: "red", critical: "red", high: "red", pending: "yellow", starting: "yellow", medium: "yellow", degraded: "yellow", initializing: "yellow" };
  const table = (at, rows, can = () => true) => ({
    kind: "table",
    rows: rows.map((r) => ({
      id: String(r.id),
      cells: Object.fromEntries(at.columns.map((c) => [c.name, cell(c.format, r[c.name], COLORS[String(r[c.name]).toLowerCase()])])),
      actions: at.actions.filter((a) => can(a.key, r)).map((a) => a.key),
      row: JSON.stringify(r),
    })),
  });
  const block = (title, facts) => ({ title, lines: Object.entries(facts).map(([label, value]) => ({ label, value: String(value) })), text: null });

  /* Hetzner */
  const machine = (id, name, status, ip, type, place, days) => ({ id, name, status, "public_net.ipv4.ip": ip, "server_type.name": type, "datacenter.location.name": place, "image.description": "Ubuntu 24.04", created: days * DAY });
  const machines = [
    machine(48213901, "web-01", "running", "203.0.113.10", "cx32", "Nuremberg", 412),
    machine(48213977, "web-02", "running", "203.0.113.24", "cx32", "Nuremberg", 388),
    machine(50117340, "staging", "running", "198.51.100.7", "cx22", "Helsinki", 131),
    machine(51940022, "build-runner", "off", "198.51.100.61", "ccx13", "Falkenstein", 47),
    machine(52001873, "old-mail", "off", "198.51.100.90", "cx22", "Falkenstein", 903),
  ];
  const canMachine = (key, m) => {
    const on = m.status === "running";
    if (key === "poweron") return !on;
    if (["shutdown", "reboot", "reset", "poweroff", "enable_rescue", "reset_password"].includes(key)) return on;
    return !["disable_rescue", "disable_backup"].includes(key);
  };
  const volumes = [
    { id: 101, name: "shop-media", size: "100 GB", status: "available", "location.name": "nbg1", server: "48213901", linux_device: "/dev/disk/by-id/scsi-0HC_Volume_101" },
    { id: 102, name: "mail-archive", size: "40 GB", status: "available", "location.name": "fsn1", linux_device: "/dev/disk/by-id/scsi-0HC_Volume_102" },
  ];

  /* Cloudflare */
  const zone = (id, name, plan, more = {}) => ({ id, name, status: "active", paused: false, "plan.name": plan, name_servers: "ada.ns.cloudflare.com, rob.ns.cloudflare.com", "account.name": "Acme Ltd", ...more });
  const zones = [
    zone("z1", "example.com", "Pro Website"), zone("z2", "example.org", "Free Website"),
    zone("z3", "shop.example", "Free Website", { paused: true }), zone("z4", "launch.example", "Free Website", { status: "pending" }),
  ];
  const SERVERS = { "web-01": "203.0.113.10", "web-02": "203.0.113.24", staging: "198.51.100.7" };
  let lastRecord = 0;
  const record = (type, name, content, more = {}) => ({ id: `r${(lastRecord += 1)}`, type, name, content, proxied: false, ttl: "auto", ...more });
  let records = [
    record("A", "example.com", "203.0.113.10 → web-01", { proxied: true }),
    record("A", "www.example.com", "203.0.113.10 → web-01", { proxied: true }),
    record("A", "staging.example.com", "198.51.100.7 → staging", { comment: "Behind Basic Auth" }),
    record("AAAA", "example.com", "2001:db8:42::10", { proxied: true }),
    record("CNAME", "docs.example.com", "acme-docs.pages.dev", { proxied: true }),
    record("MX", "example.com", "10 mx1.mail.example.net"), record("MX", "example.com", "20 mx2.mail.example.net"),
    record("TXT", "example.com", "v=spf1 include:_spf.mail.example.net ~all", { ttl: "3600" }),
    record("TXT", "_dmarc.example.com", "v=DMARC1; p=quarantine; rua=mailto:postmaster@example.com", { ttl: "3600" }),
    record("TXT", "mail._domainkey.example.com", "v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC7vexampleexampleexampleexampleexampleexampleexampleIDAQAB", { ttl: "3600", comment: "Rotated in October" }),
    record("CAA", "example.com", '0 issue "letsencrypt.org"'),
    ...Array.from({ length: 48 }, (_, i) => record("A", `client-${String(i + 1).padStart(2, "0")}.example.com`, i % 3 ? "203.0.113.24 → web-02" : "203.0.113.10 → web-01", { proxied: i % 4 !== 0 })),
  ];
  const buckets = ["acme-media", "acme-backups", "acme-logs"].map((name, i) => ({ id: name, name, location: i ? "WEUR" : "EEUR", storage_class: i === 1 ? "InfrequentAccess" : "Standard", creation_date: (90 + i * 140) * DAY }));

  /* AWS */
  const instance = (n, name, state, type, ip, days) => ({ id: `i-0a1b2c3d4e5f6070${n}`, name, "instanceState.name": state, instanceType: type, ipAddress: ip, privateIpAddress: `10.0.1.${10 + n}`, "placement.availabilityZone": "eu-west-1a", launchTime: days * DAY });
  const instances = [
    instance(1, "web-eu-1", "running", "t3.medium", "203.0.113.80", 212), instance(2, "worker-eu-1", "running", "c7g.large", "203.0.113.81", 96),
    instance(3, "old-import", "stopped", "t3.small", null, 640),
  ];
  const canInstance = (key, i) => (key === "StartInstances" ? i["instanceState.name"] === "stopped" : /^(Stop|Reboot)/.test(key) ? i["instanceState.name"] === "running" : true);

  /* Hackly */
  const finding = (id, severity, title, subject, category, status, days) => ({ id, severity, title, subject, category_label: category, status, created_at: days * DAY });
  const findings = [
    finding("f1", "High", "Session cookie without the Secure flag", "shop.example", "Cookies", "open", 1),
    finding("f2", "Medium", "Content-Security-Policy is missing", "example.com", "Headers", "open", 1),
    finding("f3", "Medium", "Outdated jQuery 3.4.1", "shop.example", "Dependencies", "open", 3),
    finding("f4", "Low", "Server version in the response headers", "example.org", "Headers", "acknowledged", 12),
  ];

  const LISTS = {
    "hetzner/servers": (at) => table(at, machines, canMachine),
    "hetzner/volumes": (at) => table(at, volumes, (key, v) => (key === "detach" ? !!v.server : key === "attach" ? !v.server : true)),
    "hetzner/ssh-keys": (at) => table(at, [{ id: 1, name: "alex@laptop", fingerprint: "b7:2f:30:a0:2f:6c:58:6c:21:04:58:61:ba:06:3b:2f", created: 500 * DAY }]),
    "cloudflare/zones": (at) => table(at, zones, (key, z) => (key === "pause" ? !z.paused : key === "unpause" ? z.paused : key === "check" ? z.status === "pending" : true)),
    "cloudflare/records": (at, context) => table(at, records.filter((r) => context.zone_name === "example.com" || r.id === "r1").map((r) => (context.zone_name === "example.com" ? r : { ...r, name: context.zone_name })), (key, r) => (key === "proxy" ? !r.proxied && /^(A|AAAA|CNAME)$/.test(r.type) : key === "unproxy" ? r.proxied : true)),
    "cloudflare/r2": (at) => table(at, buckets),
    "backblaze/buckets": (at) => table(at, [{ id: "e73ede9c9c8412db49f60715", bucketName: "acme-backups", bucketType: "allPrivate", lifecycleRules: "30 days", bucketId: "e73ede9c9c8412db49f60715" }, { id: "a71f544e781e6891531b001a", bucketName: "acme-public", bucketType: "allPublic", bucketId: "a71f544e781e6891531b001a" }]),
    "aws/overview": () => ({ kind: "info", info: [
      block("Account", { Account: "123456789012", User: "arn:aws:iam::123456789012:user/cipi", Region: "eu-west-1" }),
      block("This month", { "So far": "184.20 USD", Forecast: "212.75 USD", "Last month": "207.31 USD" }),
      { title: "By service", lines: [{ label: "EC2", value: "96.10 USD" }, { label: "RDS", value: "51.40 USD" }, { label: "S3", value: "22.05 USD" }, { label: "CloudFront", value: "14.65 USD" }], text: null },
      { title: "Note", lines: null, text: "Cost Explorer updates its figures a few times a day." },
    ] }),
    "aws/ec2": (at) => table(at, instances, canInstance),
    "aws/s3": (at) => table(at, ["acme-assets", "acme-invoices"].map((name, i) => ({ id: name, name, Name: name, BucketRegion: "eu-west-1", CreationDate: (300 + i * 90) * DAY }))),
    "hackly/overview": () => ({ kind: "info", info: [block("Plan", { Name: "Team", "Scans left": "38 of 50", "Renews on": "14 December 2026" }), block("Open findings", { High: 1, Medium: 2, Low: 0 })] }),
    "hackly/targets": (at) => table(at, ["example.com", "example.org", "shop.example"].map((domain, i) => ({ id: domain, domain, verified: i < 2, status: i < 2 ? "active" : "pending", open_findings: [1, 0, 2][i], "latest_scan.status": i < 2 ? "completed" : null, created_at: 60 * DAY }))),
    "hackly/findings": (at, context) => table(at, findings.filter((f) => (!context.status || f.status === context.status) && (!context.severity || f.severity.toLowerCase() === context.severity))),
    "hackly/target-findings": (at, context) => table(at, findings.filter((f) => f.subject === context.domain)),
  };

  const OPTIONS = {
    server_type: ["cx22 · 2 vCPU, 4 GB, 3.79 EUR/month", "cx32 · 4 vCPU, 8 GB, 6.80 EUR/month", "ccx13 · 2 dedicated vCPU, 8 GB, 12.49 EUR/month"], location: ["nbg1 · Nuremberg", "fsn1 · Falkenstein", "hel1 · Helsinki", "ash · Ashburn"],
    image: ["ubuntu-24.04 · Ubuntu 24.04", "debian-13 · Debian 13"], ssh_keys: ["1 · alex@laptop", "2 · deploy"], firewalls: ["11 · web", "12 · office-only"], account: ["acc1 · Acme Ltd"], server: ["48213901 · web-01", "48213977 · web-02", "50117340 · staging"],
  };
  const servers = () => Object.entries(SERVERS).map(([name, ip]) => ({ value: name, label: `${name} · ${ip}` }));
  const optionsOf = ({ field: name }) => {
    if (["content", "value"].includes(name)) return servers();
    if (!OPTIONS[name]) return fail("provider", "The token may not read this list.");
    return OPTIONS[name].map((o) => ({ value: o.split(" · ")[0], label: o.split(" · ").slice(1).join(" · ") }));
  };

  const outcome = (more) => ({ message: null, title: null, data: null, poll: null, ...more });
  const secret = (title, facts) => outcome({ title, data: { ...block("", facts) } });
  const RUNS = {
    "hetzner/servers/create": ({ input }) => {
      machines.push(machine(53000000 + machines.length, input.name, "starting", "198.51.100.120", input.server_type, "Nuremberg", 0));
      return secret("Server created", { Server: input.name, IPv4: "198.51.100.120", "Root password": "tXhR7wqLm4Vc9KpE" });
    },
    "hetzner/servers/enable_rescue": () => secret("Rescue mode", { User: "root", Password: "Rk3vWn8sTq2YbZ5d" }),
    "cloudflare/zones/show-settings": () => outcome({ title: "Zone settings", data: block("", { ssl: "strict", always_use_https: "on", min_tls_version: "1.2", security_level: "medium", brotli: "on" }) }),
    "cloudflare/zones/purge": () => outcome({ message: "The cache is purged" }),
    "cloudflare/records/export": () => outcome({ title: "example.com.zone", data: { title: "", lines: null, text: records.slice(0, 11).map((r) => `${r.name}.\t${r.ttl === "auto" ? 1 : r.ttl}\tIN\t${r.type}\t${r.content}`).join("\n") } }),
    "backblaze/buckets/app-key": () => secret("Key for acme-backups", { AWS_ACCESS_KEY_ID: "003a71f544e781e0000000007", AWS_SECRET_ACCESS_KEY: "K003example/ExampleKeyExampleKey12", AWS_DEFAULT_REGION: "eu-central-003", AWS_BUCKET: "acme-backups" }),
    "hackly/findings/prompt": () => outcome({ message: "Hackly is writing the prompt", poll: "prompt:f1" }),
  };
  const POWER = { poweron: "running", shutdown: "off", poweroff: "off" };

  function run(at, ask) {
    const row = ask.row ? JSON.parse(ask.row) : null;
    const known = sections[at.connector].find((s) => s.key === ask.section);
    const act = (ask.toolbar ? known.toolbar : known.actions).find((a) => a.key === ask.action);
    if (act.opens) return { opens: act.opens, scope: { zone_id: String(row.id), zone_name: row.name, domain: row.domain, bucket: row.name, full_name: row.full_name } };
    const own = RUNS[`${at.connector}/${ask.section}/${ask.action}`];
    if (own) return own({ row, input: ask.input });
    if (ask.section === "servers") {
      const index = machines.findIndex((m) => m.id === row?.id);
      if (ask.action === "delete") machines.splice(index, 1);
      else if (POWER[ask.action]) machines[index].status = POWER[ask.action];
    }
    if (ask.section === "records") {
      const input = ask.input;
      const ip = SERVERS[input.content];
      const next = { ...input, content: ip ? `${ip} → ${input.content}` : input.content, ttl: input.ttl === "1" ? "auto" : input.ttl };
      if (ask.action === "create") records = [record(next.type, next.name, next.content, next), ...records];
      else if (ask.action === "delete") records = records.filter((r) => r.id !== row.id);
      else if (ask.action === "edit") records = records.map((r) => (r.id === row.id ? { ...r, ...next } : r));
      else records = records.map((r) => (r.id === row.id ? { ...r, proxied: ask.action === "proxy" } : r));
    }
    return outcome({ message: `${act.label}: done` });
  }

  function answer({ id, ask }) {
    const at = accounts.find((a) => a.id === id) ?? fail("no_account", "This account is not connected any more.");
    if (shot.providers === "offline") fail("provider", `${catalog.find((c) => c.key === at.connector).label} does not answer: Could not resolve host.`);
    if (!at.healthy) fail("provider", at.status);
    if (ask.method === "poll") return outcome({ title: "Prompt", data: { title: "", lines: null, text: "Fix the session cookie of shop.example.\n\nSet SESSION_SECURE_COOKIE=true in .env, then check that the login still works over HTTPS." } });
    const known = sections[at.connector]?.find((s) => s.key === ask.section) ?? fail("refused", "There is no such section.");
    if (ask.method === "list") return LISTS[`${at.connector}/${ask.section}`]?.(known, ask.context) ?? table(known, []);
    if (ask.method === "options") return optionsOf(ask);
    if (ask.method === "run") return run(at, ask);
    const row = ask.row ? JSON.parse(ask.row) : {};
    const act = (ask.toolbar ? known.toolbar : known.actions).find((a) => a.key === ask.action);
    return Object.fromEntries(act.fields.map((f) => [f.name, f.name === "content" ? (row.content ?? "").split(" → ").pop() : f.name === "ttl" ? 1 : (row[f.name] ?? f.default)]));
  }

  const php = shot.providers === "no-php" ? null : "8.4";
  const INSTALLING = { type: "job_progress", state: "running", phase: "Installing", next_cursor: 0, error: null, log: ["Downloading php-8.5.1-macos-aarch64.tar.gz"] };
  const check = (at) => ({ ...at, checked_at: NOW });
  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    connectors_state: () => ({ bundled: shot.providers !== "not-bundled", php, accounts }),
    connectors_catalog: () => catalog,
    connectors_sections: ({ connector }) => sections[connector] ?? fail("unexpected", "The made-up data has no pages for this provider."),
    connectors_values: () => ({ values: { region: "eu-west-1" }, stored: ["token", "key", "secret", "api_token"] }),
    connectors_save: ({ draft }) => {
      const secretField = Object.values(draft.values).find((v) => typeof v === "string" && v.startsWith("wrong"));
      if (secretField) fail("provider", "Invalid API Token (code 1000)");
      const id = draft.id ?? `9${String(accounts.length).padStart(15, "0")}`;
      const saved = account(id, draft.connector, draft.name, "ok", { checked_at: NOW });
      accounts = [...accounts.filter((a) => a.id !== id), saved];
      return slow(saved, 700);
    },
    connectors_verify: ({ id }) => {
      accounts = accounts.map((a) => (a.id === id ? check(a) : a));
      return slow(accounts.find((a) => a.id === id), 500);
    },
    connectors_remove: ({ id }) => {
      accounts = accounts.filter((a) => a.id !== id);
      return null;
    },
    connectors_servers: () => null,
    ...(shot.providers === "no-php" && { install_php_streamed: () => ({ type: "job_started", job_id: "job-php" }), job_status: () => INSTALLING }),
    connectors_ask: (args) => slow(null).then(() => answer(args)),
  };
})();
