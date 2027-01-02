/*
 * Fixtures for the Vault area: see ../mock.js.
 *
 * A freelance developer's vault: five projects, about forty items. It lives in
 * `globalThis.__VAULT`, so the SSH and database mocks can use the same items:
 * `__VAULT.ids.harbourWeb` and friends are stable, and `__VAULT.items` holds
 * the full items, secrets included. Changes made through the commands stick
 * until the page reloads.
 *
 * `__SHOT.vault`: "locked", "empty", "key_missing", "file" (the key store is a
 * file), "error" or "loading"; `__SHOT.vaultImport`: "backup", "bitwarden",
 * "csv" or "ssh" (what the next chosen file turns out to be).
 * `__SHOT.cipiLink`: "app" (a pasted Cipi link is of an app, not of a server),
 * or "clicked" (one was clicked and waits).
 */
(() => {
  const shot = { ...Object.fromEntries(new URLSearchParams(globalThis.location?.search ?? "")), ...globalThis.__SHOT };
  /* `__SHOT.browsers`: "off", or "asks" (one waits to be let in). */
  const browsers = {
    on: shot.browsers !== "off",
    browsers: [
      { id: "chrome", name: "Google Chrome", family: "chrome", page: "chrome://extensions" },
      { id: "brave", name: "Brave", family: "chrome", page: "brave://extensions" },
      { id: "firefox", name: "Firefox", family: "firefox", page: "about:debugging#/runtime/this-firefox" },
    ],
    pairs: [{ id: "a1b2c3d4", name: "Google Chrome", since: 1795777400 - 86400 * 9, used: 1795777400 - 240 }],
    waiting: shot.browsers === "asks" ? { name: "Brave", number: "4172" } : null,
    folder: "/Users/maya/Library/Application Support/sh.cipi.Cipi/browser/Cipi Passwords",
  };
  const NOW = 1795777400;
  const MIN = 60;
  const HOUR = 3600;
  const DAY = 86400;
  const clone = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
  const hex = (text) => [...text].map((c) => c.codePointAt(0).toString(16).padStart(2, "0")).join("");
  const id = (name) => hex(name).slice(0, 32).padEnd(32, "0");

  const projects = [
    ["harbour", "Harbour Books", "Online bookshop on Laravel. Deploys on Tuesday mornings, never on Fridays.\nMaya runs the shop (maya@harbourbooks.example), Theo looks after the warehouse integration.", 420],
    ["meadow", "Meadow Clinic", "Booking system and patient portal. Everything on production goes through the bastion.\nAccess is audited: use your own account, not the shared one.", 300],
    ["atlas", "Atlas Rentals", "", 210],
    ["studio", "My studio", "Invoices, domains and tools I pay for.", 700],
    ["home", "Home", "", 700],
  ].map(([key, name, notes, days]) => ({
    id: id(`p-${key}`), name, notes, created_at: NOW - days * DAY, updated_at: NOW - 12 * DAY,
  }));

  const items = [];
  const ids = {};
  let nth = 0;
  const add = (key, project, name, data, more = {}) => {
    nth += 1;
    ids[key] = id(key);
    items.push({
      id: ids[key], project_id: project ? id(`p-${project}`) : null, folder: "", name, favorite: false, tags: [], notes: "",
      created_at: NOW - (90 + nth * 3) * DAY, updated_at: NOW - (3 + ((nth * 7) % 60)) * DAY, last_used_at: null, trashed_at: null,
      data, ...more,
    });
  };
  const login = (username, password, url, more = {}) => ({
    kind: "login", username, password, urls: url ? [url] : [], codes: [], fields: [], history: [], ...more,
  });
  const token = (secret, url = "", expires_on = "") => ({ kind: "token", secret, url, expires_on });
  const ssh = (username, host, more = {}) => ({
    kind: "ssh", host, port: 22, username, auth: { method: "agent" }, jump_id: null, directory: "", startup_command: "",
    environment: "none", ...more,
  });
  const database = (engine, host, username, name, more = {}) => ({
    kind: "database", engine, host, port: { mysql: 3306, mariadb: 3306, postgres: 5432, redis: 6379 }[engine] ?? 0,
    username, password: engine === "sqlite" ? "" : "vR7-hollow-Tide-39", database: name, path: "", tls: "prefer", ssh_id: null,
    read_only: false, environment: "none", ...more,
  });
  const key = (public_key, fingerprint, passphrase = "") => ({
    kind: "ssh_key", private_key: "-----BEGIN OPENSSH PRIVATE KEY-----\nZmljdGlvbmFsIGtleSBmb3IgYSBzY3JlZW5zaG90\n-----END OPENSSH PRIVATE KEY-----\n",
    passphrase, public_key, fingerprint, algorithm: "ssh-ed25519",
  });
  const TOTP = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const withKey = (name) => ({ method: "key", key_id: id(name) });

  add("keyWork", null, "Work laptop", key("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBq0m7W1fJpYc2hvdC1vbmx5LWtleS1ub3QtcmVhbC0wMQ dev@laptop", "SHA256:q3Kx0m8bVn2wS7tYp1LzRfD6hJcXeUaGi4oQ9sNvB5E", "correct horse"), { last_used_at: NOW - 2 * HOUR, tags: ["ed25519"] });
  add("keyDeploy", "harbour", "Deploy key", key("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDz4k9R2gLqXc2hvdC1vbmx5LWtleS1ub3QtcmVhbC0wMg deploy@harbour", "SHA256:Zt8yC5uHn4mPq1RjWx7vKd3bLsFgE0aTiO6rN9YhU2M"), { folder: "Servers" });
  add("keyClinic", "meadow", "Clinic access key", key("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHs7n1T5wQzYc2hvdC1vbmx5LWtleS1ub3QtcmVhbC0wMw dev@meadow", "SHA256:Lm2sX9qBv6nTz4RkPc8yWf1jHd5gUeA7iO3tK0rYxNE", "clinic-2026"), {});

  add("harbourWeb", "harbour", "Web 1", ssh("deploy", "web1.harbourbooks.example.com", { auth: withKey("keyDeploy"), environment: "production", directory: "/var/www/harbour/current" }), { folder: "Servers", favorite: true, last_used_at: NOW - 26 * MIN });
  add("harbourWorker", "harbour", "Queue worker", ssh("deploy", "worker.harbourbooks.example.com", { auth: withKey("keyDeploy"), environment: "production" }), { folder: "Servers", last_used_at: NOW - 3 * DAY });
  add("harbourStaging", "harbour", "Staging", ssh("deploy", "staging.harbourbooks.example.com", { auth: withKey("keyDeploy"), environment: "staging", directory: "/var/www/harbour" }), { folder: "Servers", last_used_at: NOW - 5 * HOUR });
  add("meadowBastion", "meadow", "Bastion", ssh("dev", "bastion.meadowclinic.example.com", { port: 2222, auth: withKey("keyClinic"), environment: "production" }), { last_used_at: NOW - DAY });
  add("meadowApp", "meadow", "Portal", ssh("portal", "10.20.0.11", { auth: withKey("keyClinic"), jump_id: id("meadowBastion"), environment: "production", directory: "/srv/portal" }), { last_used_at: NOW - DAY, favorite: true });
  add("meadowStaging", "meadow", "Portal staging", ssh("portal", "staging.meadowclinic.example.com", { auth: withKey("keyClinic"), environment: "staging" }), {});
  add("atlasBox", "atlas", "Atlas VPS", ssh("root", "vps.atlasrentals.example.com", { auth: { method: "password", password: "Kelp9-orbit-Lantern" }, environment: "production" }), { last_used_at: NOW - 9 * DAY });
  add("homeServer", "home", "Home server", ssh("me", "nas.home.example.com", { auth: { method: "key_file", path: "~/.ssh/id_ed25519", passphrase: "" }, port: 2202 }), { tags: ["backup"], last_used_at: NOW - 6 * DAY });

  add("harbourDb", "harbour", "Shop database", database("mysql", "127.0.0.1", "harbour", "harbour_production", { ssh_id: id("harbourWeb"), environment: "production", read_only: true }), { folder: "Databases", favorite: true, last_used_at: NOW - 48 * MIN });
  add("harbourDbStaging", "harbour", "Shop staging", database("mysql", "127.0.0.1", "harbour", "harbour_staging", { ssh_id: id("harbourStaging"), environment: "staging" }), { folder: "Databases", last_used_at: NOW - 4 * HOUR });
  add("harbourRedis", "harbour", "Cache and queues", database("redis", "127.0.0.1", "", "0", { ssh_id: id("harbourWorker"), environment: "production" }), { folder: "Databases" });
  add("meadowDb", "meadow", "Patients", database("postgres", "10.20.0.31", "portal_ro", "portal", { ssh_id: id("meadowBastion"), environment: "production", read_only: true, tls: "verify" }), { last_used_at: NOW - 2 * DAY });
  add("meadowDbStaging", "meadow", "Portal staging", database("postgres", "staging.meadowclinic.example.com", "portal", "portal_staging", { environment: "staging" }), {});
  add("atlasDb", "atlas", "Bookings", database("mariadb", "vps.atlasrentals.example.com", "atlas", "bookings", { ssh_id: id("atlasBox"), environment: "production" }), {});
  add("localNotes", "studio", "Time tracking", database("sqlite", "", "", "", { path: "~/Documents/timesheet.sqlite" }), {});

  add("harbourAdmin", "harbour", "Shop admin", login("dev@studio.example", "vT9$kq2LpX7!wZ4m", "https://harbourbooks.example.com/admin", {
    codes: [{ label: "Staff account", secret: TOTP }, { label: "Owner account", secret: "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU" }],
    fields: [
      { label: "Backup codes", value: "4821 9930 1175 6402 8857 2093", hidden: true },
      { label: "Support PIN", value: "7714", hidden: true },
      { label: "Shop number", value: "HB-20418", hidden: false },
    ],
    history: [
      { password: "Harbour!2025", replaced_at: NOW - 120 * DAY },
      { password: "Harbour!2024", replaced_at: NOW - 480 * DAY },
    ],
  }), { favorite: true, tags: ["admin", "2fa"], last_used_at: NOW - 14 * MIN, notes: "The staff account is separate. Ask Maya before you change roles." });
  add("harbourStripe", "harbour", "Payments dashboard", login("dev@studio.example", "marble-canyon-Drift-81-oboe", "https://dashboard.payments.example.com", { codes: [{ label: "", secret: TOTP }] }), { tags: ["billing", "2fa"], last_used_at: NOW - 7 * HOUR });
  add("harbourMail", "harbour", "Newsletter", login("shop@harbourbooks.example", "Harbour!2025", "https://app.newsletter.example.com"), { tags: ["marketing"] });
  add("harbourCdn", "harbour", "CDN", login("dev@studio.example", "q8#Lw2!nRt5zPv", "https://dash.cdn.example.com"), { folder: "Servers" });
  add("harbourApiKey", "harbour", "Payments API key", token("pay_live_example_4f81c2d9", "https://dashboard.payments.example.com/apikeys", "2026-12-04"), { tags: ["billing"], last_used_at: NOW - 4 * DAY });
  add("harbourDeployToken", "harbour", "Deploy token", token("deploy-example-7c41", "https://git.example.com/harbour/shop/-/settings"), {});
  add("harbourRunbook", "harbour", "If checkout stops", { kind: "note" }, { tags: ["runbook"], favorite: true, notes: "1. Look at the queue worker first: supervisorctl status.\n2. The payments status page is status.payments.example.com.\n3. Put the shop in maintenance with php artisan down --render=errors::503.\n4. Call Maya before you roll back." });

  add("meadowPortal", "meadow", "Patient portal", login("dev.access", "Gx4!pine-Quartz-70", "https://portal.meadowclinic.example.com/staff", { codes: [{ label: "", secret: TOTP }] }), { tags: ["2fa"], last_used_at: NOW - 2 * DAY });
  add("meadowSms", "meadow", "SMS gateway", login("meadow-clinic", "clinic2023", "https://console.sms.example.com"), {});
  add("meadowSmsKey", "meadow", "SMS API key", token("sms_example_9f2", "https://console.sms.example.com/keys", "2027-03-31"), {});
  add("meadowVpn", "meadow", "VPN settings", { kind: "note" }, { notes: "Server: vpn.meadowclinic.example.com\nGroup: contractors\nThe certificate is renewed every January by their IT." });

  add("atlasPanel", "atlas", "Hosting panel", login("atlas-rentals", "Kelp9-orbit-Lantern", "https://panel.hosting.example.com"), { last_used_at: NOW - 9 * DAY });
  add("atlasCms", "atlas", "Website admin", login("admin", "atlas123", "https://atlasrentals.example.com/wp-admin"), { tags: ["wordpress"] });
  add("atlasMaps", "atlas", "Maps API key", token("maps-example-key-19", "https://console.maps.example.com", "2026-11-20"), {});

  add("studioRegistrar", "studio", "Domain registrar", login("dev@studio.example", "sorrel-Basin-48-kite-Umber", "https://my.registrar.example.com", { codes: [{ label: "", secret: TOTP }] }), { favorite: true, tags: ["domains", "2fa"], last_used_at: NOW - 5 * DAY });
  add("studioGit", "studio", "Git hosting", login("devstudio", "h2K!mossy-Ferry-55", "https://git.example.com", { codes: [{ label: "", secret: TOTP }] }), { tags: ["2fa"], last_used_at: NOW - 3 * HOUR });
  add("studioInvoices", "studio", "Invoicing", login("dev@studio.example", "lichen-Harp-29-Volt", "https://app.invoices.example.com"), { tags: ["billing"], last_used_at: NOW - 8 * DAY });
  add("studioCloud", "studio", "Cloud account", login("dev@studio.example", "z6$Nfr9@TqLm3xEw", "https://console.cloud.example.com", { codes: [{ label: "", secret: TOTP }] }), { tags: ["2fa", "billing"] });
  add("studioCloudToken", "studio", "Cloud API token", token("cloud-example-4f9", "https://console.cloud.example.com/tokens", "2027-06-30"), {});
  add("studioLicence", "studio", "Font licence", { kind: "note" }, { notes: "Order 20418, five desktops and one web domain." });

  add("homeRouter", "home", "Router", login("admin", "Willow-crane-12", "http://192.168.1.1"), {});
  add("homeWifi", "home", "Wi-Fi", { kind: "note" }, { notes: "Network: Larkspur\nPassword: tangerine-otter-kettle" });
  add("looseForum", null, "PHP forum", login("devstudio", "summer2019", "https://forum.php.example.com"), {});
  add("oldPanel", "atlas", "Old hosting panel", login("atlas", "atlas123", "https://old.hosting.example.com"), { trashed_at: NOW - 4 * DAY });
  add("oldToken", "harbour", "Payments test key", token("pay_test_example"), { trashed_at: NOW - 11 * DAY });

  const settings = { lock_after_minutes: 15, lock_on_sleep: true, clear_clipboard_seconds: 30 };
  let status = { state: "open", protection: "password", key_store: "keychain" };
  if (shot.vault === "locked") status = { state: "locked", reason: "password", key_store: "keychain" };
  if (shot.vault === "key_missing") status = { state: "locked", reason: "key_missing", key_store: "keychain" };
  if (shot.vault === "file") status = { state: "open", protection: "system", key_store: "file" };
  if (shot.vault === "empty") {
    status = { state: "open", protection: "system", key_store: "keychain" };
    projects.length = 0;
    items.length = 0;
  }
  const store = { ids, projects, items, settings, now: NOW };
  globalThis.__VAULT = store;

  const fail = (code, message) => { throw { code, message }; };
  const find = (itemId) => store.items.find((i) => i.id === itemId) ?? fail("not_found", "not in the vault any more");
  const address = (user, host, port, usual) => `${user ? `${user}@` : ""}${host}${port && port !== usual ? `:${port}` : ""}`;
  const detail = ({ data }) => {
    switch (data.kind) {
      case "login": return data.username;
      case "token": return data.url;
      case "ssh": return address(data.username, data.host, data.port, 22);
      case "ssh_key": return data.fingerprint;
      case "database":
        return data.engine === "sqlite" ? data.path : address(data.username, data.host, data.port, { postgres: 5432, redis: 6379 }[data.engine] ?? 3306);
      default: return "";
    }
  };
  const summary = (item) => {
    const { data, notes, ...rest } = item;
    return {
      ...rest, kind: data.kind, detail: detail(item), environment: data.environment ?? "none",
      url: data.kind === "login" ? (data.urls[0] ?? null) : null, codes: (data.codes ?? []).map((c) => c.label), engine: data.engine ?? null,
      expires_on: data.expires_on || null, via: data.jump_id ?? data.ssh_id ?? null,
    };
  };
  const reference = (item) => ({ id: item.id, name: item.name, kind: item.data.kind });
  const needs = ({ data }) => [data.jump_id, data.ssh_id, data.auth?.key_id].filter(Boolean);
  const SECRET = new Set(["password", "secret", "private_key", "passphrase"]);
  const fields = ({ data }) => {
    const out = [];
    const put = (key, value, hidden = SECRET.has(key), label) => {
      if (value) out.push({ key, ...(label ? { label } : {}), value: hidden ? null : String(value) });
    };
    if (data.kind === "login") {
      put("username", data.username);
      put("password", data.password);
      data.urls.forEach((url, n) => put(`url:${n}`, url));
      data.fields.forEach((f, n) => put(`custom:${n}`, f.value, f.hidden, f.label));
    } else if (data.kind === "token") {
      put("secret", data.secret);
      put("url", data.url);
      put("expires_on", data.expires_on);
    } else if (data.kind === "ssh") {
      put("host", data.host);
      put("port", data.port);
      put("username", data.username);
      put("password", data.auth.password);
      put("key_path", data.auth.path);
      put("directory", data.directory);
      put("startup_command", data.startup_command);
    } else if (data.kind === "ssh_key") {
      put("public_key", data.public_key);
      put("fingerprint", data.fingerprint);
      put("algorithm", data.algorithm);
      put("private_key", data.private_key);
      put("passphrase", data.passphrase);
    } else if (data.kind === "database") {
      put("host", data.host);
      put("port", data.port);
      put("username", data.username);
      put("password", data.password);
      put("database", data.database);
      put("path", data.path);
    }
    return out;
  };
  const rate = (password) => {
    if (!password || /^(atlas|summer|clinic|password)/i.test(password)) return "terrible";
    if (/^[A-Z][a-z]+!\d{4}$/.test(password) || password.length < 9) return "weak";
    if (password.length < 14) return "fair";
    return password.length < 18 ? "good" : "strong";
  };
  const view = (item) => ({
    ...summary(item), fields: fields(item), notes: item.notes,
    strength: item.data.password && item.data.kind === "login" ? rate(item.data.password) : null,
    history: (item.data.history ?? []).map((old) => old.replaced_at),
    same_password: item.data.kind === "login" && item.data.password
      ? store.items.filter((i) => i.id !== item.id && !i.trashed_at && i.data.kind === "login" && i.data.password === item.data.password).map(reference)
      : [],
    uses: needs(item).map(find).map(reference),
    used_by: store.items.filter((i) => !i.trashed_at && needs(i).includes(item.id)).map(reference),
  });
  const value = (item, name) => {
    const [part, at] = name.split(":");
    const { data } = item;
    if (part === "url" && at !== undefined) return data.urls[at];
    if (part === "custom") return data.fields[at].value;
    if (part === "history") return data.history[at].password;
    if (part === "notes") return item.notes;
    if (data.kind === "ssh" && ["password", "passphrase"].includes(part)) return data.auth[part];
    return part === "key_path" ? data.auth.path : data[part];
  };
  const secretFor = (name) => (SECRET.has(name.split(":")[0]) || /^(custom|history)/.test(name) ? settings.clear_clipboard_seconds : null);
  const code = (at = 0) => ({ code: ["482916", "073554", "915208"][at % 3], seconds_left: 19, period: 30 });

  const WORDS = ["harbor", "violet", "tundra", "copper", "lantern", "meadow", "orbit", "saffron"];
  const generated = ({ recipe }) => {
    if (recipe.kind === "words") {
      const words = WORDS.slice(0, recipe.count).map((w) => (recipe.capitalize ? w[0].toUpperCase() + w.slice(1) : w));
      return { password: words.join(recipe.separator) + (recipe.digit ? "7" : ""), bits: Math.round(recipe.count * 12.9) };
    }
    const base = "vT9$kq2LpX7!wZ4mRb8c&Nd6Yh3Js5Gf0Qa".repeat(4);
    const chars = recipe.symbols ? base : base.replace(/[^A-Za-z0-9]/g, "e");
    return { password: chars.slice(0, recipe.length), bits: Math.round(recipe.length * 6.2) };
  };

  /* Imports: a canned preview per kind of file. */
  let importing = null;
  const row = (n, kind, name, line, project, because = "new", more = {}) => ({
    id: id(`in-${n}`), kind, name, detail: line, project, folder: "", action: because === "same" ? "nothing" : ["newer", "older", "trashed"].includes(because) ? "update" : "add",
    because, twin: null, taken: !["same", "older", "duplicate"].includes(because), ...more,
  });
  const previews = {
    backup: () => [
      row(1, "login", "Shop admin", "dev@studio.example", "Harbour Books", "newer"),
      row(2, "login", "Payments dashboard", "dev@studio.example", "Harbour Books", "same"),
      row(3, "ssh", "Web 2", "deploy@web2.harbourbooks.example.com", "Harbour Books"),
      row(4, "database", "Search index", "search@10.0.4.9", "Harbour Books"),
      row(5, "note", "If checkout stops", "", "Harbour Books", "older"),
      row(6, "login", "Old hosting panel", "atlas", "Atlas Rentals", "trashed"),
      row(7, "login", "Library", "me@home.example", "Reading group"),
    ],
    bitwarden: () => [
      row(1, "login", "Cloud account", "dev@studio.example", null, "duplicate", { twin: "Cloud account", folder: "Work" }),
      row(2, "login", "Domain registrar", "dev@studio.example", null, "similar", { twin: "Domain registrar", folder: "Work" }),
      row(3, "login", "Train tickets", "me@home.example", null, "new", { folder: "Travel" }),
      row(4, "login", "Airline miles", "me@home.example", null, "new", { folder: "Travel" }),
      row(5, "note", "Passport", "", null, "new", { folder: "Travel" }),
      row(6, "login", "Video streaming", "me@home.example", null, "new", { folder: "House" }),
      row(7, "ssh_key", "Old laptop key", "SHA256:x", null, "new"),
    ],
    csv: () => [
      row(1, "login", "Printer", "office", null),
      row(2, "login", "Parcel service", "shop@harbourbooks.example", null),
      row(3, "login", "Hosting panel", "atlas-rentals", null, "duplicate", { twin: "Hosting panel" }),
    ],
    ssh: () => [
      row(1, "ssh", "atlas", "root@vps.atlasrentals.example.com", null, "duplicate", { twin: "Atlas VPS" }),
      row(2, "ssh", "build", "ci@build.example.com", null),
      row(3, "ssh", "logs", "ops@logs.example.com:2200", null),
    ],
  };
  const sources = { backup: "cipi_backup", bitwarden: "bitwarden", csv: "other_csv", ssh: "ssh_config" };
  const files = { backup: "cipi-backup-2026-11-20.cipi", bitwarden: "bitwarden_export_20261127.json", csv: "passwords-office.csv", ssh: "config" };
  const CSV_COLUMNS = [["Service", "Printer", "name"], ["Address", "http://192.168.1.40", "url"], ["Login", "office", "username"], ["Pass phrase", "p•••••", "password"], ["Department", "O•••••", "field"]];
  const importState = () => {
    if (!importing) return null;
    const { kind, step, rows, placement, mode, columns } = importing;
    const shown = step === "preview" ? rows : [];
    const count = (test) => shown.filter(test).length;
    const names = [...new Set(shown.map((r) => r.project).filter(Boolean))];
    const removed = mode === "replace" && step === "preview" ? store.items.filter((i) => !i.trashed_at).slice(0, 34).map(reference) : [];
    const target = placement.project.to === "new" ? placement.project.name : store.projects.find((p) => p.id === placement.project.id)?.name;
    return clone({
      file: files[kind], source: sources[kind], step, made_at: kind === "backup" ? NOW - 7 * DAY : null, columns,
      has_folders: kind === "bitwarden", has_projects: kind === "backup", placement, mode,
      plan: {
        items: shown.map((r) => ({
          ...r,
          project: target ?? (placement.groups === "projects" && r.folder ? r.folder : r.project),
          folder: !target && placement.groups === "projects" ? "" : r.folder,
        })),
        projects: names.map((name) => ({ name, new: !store.projects.some((p) => p.name === name), items: count((r) => r.project === name && r.taken) })),
        removed,
        outcome: {
          added: count((r) => r.taken && r.action === "add"), updated: count((r) => r.taken && r.action === "update"), skipped: count((r) => !r.taken),
          removed: removed.length, projects: kind === "backup" ? 1 : 0, queries: kind === "backup" ? 3 : 0, snippets: kind === "backup" ? 2 : 0, hosts: 0,
        },
      },
      left_out: kind === "bitwarden" ? [{ name: "Identity", reason: "It is empty." }] : kind === "ssh" ? [{ name: "github.com", reason: "It signs in as git, so it hosts repositories and has no shell." }] : [],
    });
  };

  const save = (draft) => {
    if (!draft.name.trim()) fail("invalid", "Give it a name.");
    const old = draft.id && find(draft.id);
    const saved = {
      ...(old || { id: id(`new-${store.items.length}`), created_at: NOW, last_used_at: null, trashed_at: null }),
      ...clone(draft), updated_at: NOW,
    };
    saved.id = old ? old.id : id(`new-${store.items.length}`);
    if (old) store.items[store.items.indexOf(old)] = saved;
    else store.items.push(saved);
    return saved.id;
  };
  /* The Cipi link that is open. Its code is the one below, whatever is pasted. */
  const LINK_CODE = "1X5FXX1801R0HEY0AB0MWWGMH";
  const LINK = "cipi://link/1/bNYVV12z9dwYAYiye37jWd29gf3OS71wAg6wloJjI3Zl4lcOWfG6scmzIacaB6uJJNe9lTwAdyb61zDfS3UgevCHWg2N_uFNLtDBTrcVaukq28BssxhMTP7wC2vBHephZoyzKVTnjH0LaX-VldXsS_zSVGO3pF53fgvSSOtzIQb9g2CocMm4yER4";
  let arrived = shot.cipiLink === "clicked" ? LINK : null;
  let link = null;
  const linkOfApp = shot.cipiLink === "app";
  const linked = linkOfApp
    ? [
        { kind: "ssh", name: "shop on web1", user: "shop", host: "203.0.113.7" },
        { kind: "database", name: "shop on web1", user: "shop", host: "127.0.0.1", engine: "mariadb", port: 3306, database: "shop", via: "shop on web1" },
      ]
    : [
        { kind: "ssh", name: "cipi on web1", user: "cipi", host: "203.0.113.7" },
        { kind: "database", name: "MariaDB on web1", user: "root", host: "127.0.0.1", engine: "mariadb", port: 3306, database: "", via: "cipi on web1" },
        { kind: "database", name: "PostgreSQL on web1", user: "postgres", host: "127.0.0.1", engine: "postgres", port: 5432, database: "postgres", via: "cipi on web1" },
        { kind: "database", name: "Valkey on web1", user: "default", host: "127.0.0.1", engine: "redis", port: 6379, database: "0", via: "cipi on web1" },
        { kind: "login", name: "root on web1", user: "root", host: "" },
      ];
  const linkState = (choices) => {
    if (!link) fail("invalid", "The link was closed. Paste it again.");
    opened();
    const there = (one) => store.items.find((i) => !i.trashed_at && i.data.kind === one.kind && i.name === one.name && i.folder === "web1");
    const left = {};
    const rows = linked.map((one, n) => {
      const key = `${one.kind}-${linked.filter((o, m) => m < n && o.kind === one.kind).length}`;
      const old = there(one);
      const needs = !old && one.via && left[one.via] ? one.via : null;
      const taken = !old && !needs && (choices?.taken?.[key] ?? true);
      if (one.kind === "ssh" && !old && !taken) left[one.name] = true;
      return {
        id: key, kind: one.kind, name: one.name, detail: one.host ? `${one.user}@${one.host}` : one.user, engine: one.engine ?? null, database: one.database || null,
        through: one.via ?? null, action: old ? "nothing" : "add", changes: [], older: false, taken, needs, asks_key: one.kind === "ssh" && !old,
      };
    });
    return {
      kind: linkOfApp ? "app" : "server", name: linkOfApp ? "shop" : "web1", server: "web1", host: "203.0.113.7", domain: linkOfApp ? "shop.example.com" : "",
      environment: linkOfApp ? "production" : "none", made_at: NOW - 2 * HOUR, folder: "web1", items: rows,
      left_out: linkOfApp ? [{ name: "stats", reason: "Cipi does not keep the password of this database: it is in the settings of the app" }] : [],
      api: linkOfApp ? null : { url: "https://panel.web1.example.com", name: "desktop-20261127-090000", expires: "2027-01-31" },
    };
  };
  const applyLink = (choices) => {
    const state = linkState(choices);
    const made = {};
    linked.forEach((one, n) => {
      if (!state.items[n].taken) return;
      const auth = choices.sign_in?.[state.items[n].id] ?? { method: "agent" };
      const port = one.port ?? 22;
      const data = {
        ssh: { kind: "ssh", host: one.host, port, username: one.user, auth, jump_id: null, directory: "", startup_command: "", environment: choices.environment },
        database: { kind: "database", engine: one.engine, host: one.host, port, username: one.user, password: "example", database: one.database, path: "", tls: "prefer", ssh_id: made[`ssh ${one.via}`] ?? null, read_only: false, environment: choices.environment },
        login: { ...login(one.user, "example", "") },
      }[one.kind];
      made[`${one.kind} ${one.name}`] = save({ id: null, project_id: choices.project_id, folder: "web1", name: one.name, favorite: false, tags: [], notes: "", data });
    });
    const first = (kind) => store.items.find((i) => i.data.kind === kind && i.folder === "web1" && !i.trashed_at)?.id ?? null;
    return { added: state.items.filter((i) => i.taken).length, updated: 0, ssh_id: first("ssh"), database_id: first("database") };
  };
  const each = (list, change) => { for (const itemId of list) change(find(itemId)); };
  const opened = () => (status.state === "open" ? undefined : fail("locked", "The vault is locked."));

  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    vault_exists: () => shot.vault !== "empty",
    vault_active: () => null,
    vault_status: () => {
      if (shot.vault === "loading") return new Promise(() => {});
      if (shot.vault === "error") fail("internal", "The keychain did not answer.");
      return clone(status);
    },
    vault_unlock: ({ password }) => {
      if (password === "wrong") fail("wrong_password", "This is not the master password.");
      status = { state: "open", protection: "password", key_store: status.key_store };
      return clone(status);
    },
    vault_lock: () => {
      status = { state: "locked", reason: "password", key_store: status.key_store };
      return clone(status);
    },
    vault_set_password: ({ current, password }) => {
      if (current === "wrong") fail("wrong_password", "This is not the master password.");
      status = { ...status, protection: password ? "password" : "system" };
      return clone(status);
    },
    vault_start_over: () => "~/Library/Application Support/cipi/vault.json.locked-1795777400",
    vault_contents: () => {
      opened();
      return clone({ projects: store.projects, items: store.items.map(summary) });
    },
    vault_item: ({ id: itemId }) => clone(find(itemId)),
    vault_view: ({ id: itemId }) => clone(view(find(itemId))),
    vault_save_item: ({ draft }) => save(draft),
    vault_duplicate_item: ({ id: itemId }) => {
      const copy = { ...clone(find(itemId)), id: id(`copy-${store.items.length}`), created_at: NOW, updated_at: NOW };
      copy.name += " copy";
      store.items.push(copy);
      return copy.id;
    },
    vault_set_favorite: ({ id: itemId, favorite }) => { find(itemId).favorite = favorite; return null; },
    vault_trash_items: (args) => { each(args.ids, (i) => { i.trashed_at = NOW; }); return null; },
    vault_restore_items: (args) => { each(args.ids, (i) => { i.trashed_at = null; }); return null; },
    vault_purge_items: (args) => {
      const before = store.items.length;
      store.items = store.items.filter((i) => !i.trashed_at || (args.ids && !args.ids.includes(i.id)));
      return before - store.items.length;
    },
    vault_move_items: (args) => { each(args.ids, (i) => { i.project_id = args.projectId; i.folder = args.folder; }); return null; },
    vault_tag_items: (args) => { each(args.ids, (i) => { i.tags = [...new Set([...i.tags, args.tag])]; }); return null; },
    vault_rename_folder: (args) => {
      const inside = store.items.filter((i) => i.project_id === args.projectId && (i.folder === args.from || i.folder.startsWith(`${args.from}/`)));
      for (const i of inside) i.folder = args.to + i.folder.slice(args.from.length);
      return inside.length;
    },
    vault_save_project: ({ draft }) => {
      const taken = store.projects.some((p) => p.id !== draft.id && p.name.toLowerCase() === draft.name.trim().toLowerCase());
      if (taken) fail("invalid", `There is already a project named ${draft.name.trim()}.`);
      const old = store.projects.find((p) => p.id === draft.id);
      if (old) return Object.assign(old, { name: draft.name.trim(), notes: draft.notes, updated_at: NOW }).id;
      const made = { id: id(`p-new-${store.projects.length}`), name: draft.name.trim(), notes: draft.notes, created_at: NOW, updated_at: NOW };
      store.projects.push(made);
      return made.id;
    },
    vault_order_projects: (args) => { store.projects.sort((a, b) => args.ids.indexOf(a.id) - args.ids.indexOf(b.id)); return null; },
    vault_remove_project: ({ id: projectId, items: what }) => {
      store.projects.splice(store.projects.findIndex((p) => p.id === projectId), 1);
      for (const i of store.items.filter((entry) => entry.project_id === projectId)) {
        i.project_id = null;
        if (what === "trash_items") i.trashed_at = NOW;
      }
      return null;
    },
    vault_copy: ({ key: name }) => secretFor(name),
    vault_copy_secret: () => settings.clear_clipboard_seconds,
    vault_copy_code: () => settings.clear_clipboard_seconds,
    vault_reveal: ({ id: itemId, key: name }) => value(find(itemId), name),
    vault_touch: ({ id: itemId }) => { find(itemId).last_used_at = NOW; return null; },
    vault_code: ({ at }) => code(at),
    vault_check_totp: ({ secret }) => (secret.length < 8 ? fail("invalid", "This is not a two-factor secret: it should be letters A to Z and digits 2 to 7, or an otpauth:// link.") : code()),
    vault_generate: generated,
    vault_strength: ({ password }) => rate(password),
    vault_key_facts: ({ text }) => (text.includes("PRIVATE KEY")
      ? { algorithm: "ssh-ed25519", public_key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBq0m7W1fJpYc2hvdC1vbmx5LWtleS1ub3QtcmVhbC0wMQ", fingerprint: "SHA256:q3Kx0m8bVn2wS7tYp1LzRfD6hJcXeUaGi4oQ9sNvB5E", encrypted: false }
      : fail("invalid", "This is not a private key. It should start with -----BEGIN.")),
    vault_read_key: () => "-----BEGIN OPENSSH PRIVATE KEY-----\nZmljdGlvbmFsIGtleSBmb3IgYSBzY3JlZW5zaG90\n-----END OPENSSH PRIVATE KEY-----\n",
    vault_settings: () => clone(settings),
    browsers_view: () => clone(browsers),
    browsers_turn: ({ on }) => (Object.assign(browsers, { on }), clone(browsers)),
    browsers_decide: ({ allow }) => {
      if (allow && browsers.waiting) browsers.pairs.push({ id: hex(browsers.waiting.name).slice(0, 16), name: browsers.waiting.name, since: NOW, used: NOW });
      browsers.waiting = null;
      return clone(browsers);
    },
    browsers_remove: ({ id: pair }) => (Object.assign(browsers, { pairs: browsers.pairs.filter((p) => p.id !== pair) }), clone(browsers)),
    browsers_open: () => null,
    vault_save_settings: (args) => { Object.assign(settings, args.settings); return null; },
    vault_link_arrived: () => { const now = arrived; arrived = null; return now; },
    vault_link_check: ({ link: pasted }) => {
      const text = pasted.replace(/\s+/g, "");
      if (!text.includes("cipi://link/")) fail("invalid", "This is not a Cipi link. It starts with cipi://link/ and the server prints it: cipi link server, or cipi link app and the name of the app.");
      if (!text.includes("cipi://link/1/")) fail("invalid", "This link was made by a newer Cipi. Update Cipi for desktop to open it.");
      return null;
    },
    vault_link_open: ({ code: typed }) => {
      if (typed.toUpperCase().replace(/[\s-]/g, "") !== LINK_CODE) fail("invalid", "This code does not open this link. The two are printed together: check that both are of the same one, and that the link was copied to its end.");
      link = true;
      return linkState();
    },
    vault_link_preview: ({ choices }) => linkState(choices),
    vault_link_apply: ({ choices }) => applyLink(choices),
    vault_link_close: () => { link = null; return null; },
    vault_link_on_clipboard: () => Boolean(link) && shot.clipboard !== "other",
    vault_link_clear_clipboard: () => null,
    servers_add_linked: ({ name, production, unchecked }) => {
      if (shot.linkedServer === "down" && !unchecked) fail("unreachable", "The server did not answer.");
      const made = {
        id: "link000001", name, url: "https://panel.web1.example.com", production, paused: false, from_cli: false, ip: "203.0.113.7", hostname: "web1", cipi: "6.4.0",
        access_client_id: null, last_seen: NOW, last_error: null,
      };
      globalThis.__MOCK_SERVERS?.push(made);
      return made;
    },
    vault_import_open: ({ path }) => {
      const kind = path === "~/.ssh/config" ? "ssh" : shot.vaultImport || "bitwarden";
      importing = {
        kind, step: { backup: "passphrase", csv: "columns" }[kind] ?? "preview", rows: previews[kind](), mode: "merge",
        placement: { project: { to: "keep" }, groups: "folders" },
        columns: kind === "csv" ? CSV_COLUMNS.map(([header, sample, column]) => ({ header, sample, column })) : [],
      };
      return importState();
    },
    vault_import_state: importState,
    vault_import_passphrase: ({ passphrase }) => {
      if (passphrase === "wrong") fail("invalid", "That passphrase does not open this backup.");
      importing.step = "preview";
      return importState();
    },
    vault_import_columns: ({ columns }) => {
      importing.columns = importing.columns.map((c, n) => ({ ...c, column: columns[n] }));
      importing.step = "preview";
      return importState();
    },
    vault_import_arrange: ({ placement, mode }) => { Object.assign(importing, { placement, mode }); return importState(); },
    vault_import_choose: (args) => {
      for (const r of importing.rows) if (args.ids.includes(r.id)) r.taken = args.taken;
      return importState();
    },
    vault_import_apply: () => {
      const { outcome } = importState().plan;
      importing = null;
      return outcome;
    },
    vault_import_cancel: () => { importing = null; return null; },
    vault_import_delete_file: () => null,
    vault_export_backup: () => store.items.filter((i) => !i.trashed_at).length,
    vault_export_plain: ({ password }) => (password === "wrong" ? fail("wrong_password", "This is not the master password.") : store.items.filter((i) => !i.trashed_at).length),
  };
})();
