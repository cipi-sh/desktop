/*
 * Fixtures for SSH in the Vault area: see ../mock.js. `__SHOT.ssh` picks a
 * case: "empty", "unknown" and "changed" (host key), "password", "refused",
 * "jump", "slow" (stays connecting), "lost", "conflict" (saving a file),
 * "locked" (a folder that can't be read).
 *
 * The terminals answer: a few commands have a believable output, the rest is
 * not found. `vault_*` here only serves until ./vault.js, loaded after this,
 * has its own; its `vault_contents` should then include `__MOCK_SSH_ITEMS`.
 */
(() => {
  const shot = globalThis.__SHOT || {};
  const mode = shot.ssh || "";
  const now = Math.floor(new Date(2026, 10, 27, 11, 3, 20).getTime() / 1000);
  const ago = (minutes) => now - minutes * 60;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const fail = (code, message) => Object.assign(new Error(message), { code });

  const projects = [
    { id: "p-shop", name: "Acme Shop", notes: "", created_at: ago(90000), updated_at: ago(90000) },
    { id: "p-blog", name: "Garden Blog", notes: "", created_at: ago(80000), updated_at: ago(80000) },
    { id: "p-lab", name: "Homelab", notes: "", created_at: ago(70000), updated_at: ago(70000) },
  ];
  const item = (id, kind, name, detail, project_id, extra) => ({
    id, kind, name, detail, project_id, folder: "", favorite: false, tags: [], environment: "none",
    created_at: ago(60000), updated_at: ago(6000), last_used_at: null, trashed_at: null, url: null,
    has_totp: false, engine: null, ...extra,
  });
  const connection = (id, host, username, extra) => ({
    id, host, port: 22, username, method: "key", key_id: "k-work", key_path: null, jump_id: null, directory: "",
    startup_command: "", environment: "none", ...extra,
  });

  const defined = [
    ["s-web1", "web-1", "p-shop", { favorite: true, last_used_at: ago(12) },
      connection("s-web1", "web-1.shop.example.com", "cipi", { environment: "production", jump_id: "s-bastion", directory: "/home/shop/current" })],
    ["s-web2", "web-2", "p-shop", { last_used_at: ago(1500) },
      connection("s-web2", "web-2.shop.example.com", "cipi", { environment: "production", jump_id: "s-bastion" })],
    ["s-worker", "Queue worker", "p-shop", { last_used_at: ago(4100) },
      connection("s-worker", "worker.shop.example.com", "cipi", { environment: "production", jump_id: "s-bastion" })],
    ["s-staging", "Staging", "p-shop", { favorite: true, last_used_at: ago(170) },
      connection("s-staging", "staging.shop.example.com", "cipi", { environment: "staging", startup_command: "tmux new -A -s main" })],
    ["s-bastion", "Bastion", "p-shop", { last_used_at: ago(13) },
      connection("s-bastion", "bastion.shop.example.com", "jump", { port: 2222 })],
    ["s-blog", "Garden", "p-blog", { last_used_at: ago(9000) },
      connection("s-blog", "garden.example.org", "root", { environment: "production", method: "password", key_id: null })],
    ["s-pi", "Raspberry", "p-lab", { favorite: true, last_used_at: ago(2900) },
      connection("s-pi", "192.168.1.40", "pi", { method: "agent", key_id: null, environment: "development" })],
    ["s-nas", "NAS", "p-lab", {},
      connection("s-nas", "nas.home.example.net", "admin", { port: 2200, method: "key_file", key_id: null, key_path: "~/.ssh/nas_ed25519" })],
    ["s-old", "Old mail server", null, {},
      connection("s-old", "mail.legacy.example.com", "", { method: "key", key_id: "k-old" })],
  ];
  const connections = defined.map(([, , , , c]) => c);
  const keys = [
    { id: "k-work", algorithm: "ssh-ed25519", fingerprint: "SHA256:Zk3v1r7mPq0cYtXh2oWbNfE5sLuJ8aKdGiR4xT9VnQw",
      public_key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJ2mXq0dVtR7sYbK4nHcW9pLfE3uGzQ8oTiA5rMxN6vB Work laptop", has_passphrase: false },
    { id: "k-ci", algorithm: "ssh-ed25519", fingerprint: "SHA256:b7Qm2LxTfR9wKcV0nEyJ5sHuPz3oGdA8iXqW1tYrMhU",
      public_key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFq8hYw3nRzT5uKcX0vLmJ2sGpBd9eWiA7oQxN4tMrEz CI deploys", has_passphrase: true },
    { id: "k-old", algorithm: "ssh-rsa", fingerprint: "SHA256:Yw8nD4kRtLz1mXvQe6cJ0hSbUgP3aFiO9rTxN5qKoWs",
      public_key: `ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAACAQ${"C7vK2mXqTn9LsRwYb4HdPzE6".repeat(6)} Old RSA`, has_passphrase: false },
  ].map((k) => ({ ...k, used_by: connections.filter((c) => c.key_id === k.id).map((c) => c.id) }));
  const keyNames = { "k-work": ["Work laptop", "p-shop"], "k-ci": ["CI deploys", "p-shop"], "k-old": ["Old RSA", null] };

  const empty = mode === "empty";
  const items = empty ? [] : [
    ...defined.map(([id, name, project, extra, c]) =>
      item(id, "ssh", name, `${c.username}@${c.host}`, project, { ...extra, environment: c.environment })),
    ...keys.map((k) => item(k.id, "ssh_key", keyNames[k.id][0], k.fingerprint, keyNames[k.id][1])),
  ];
  globalThis.__MOCK_SSH_ITEMS = items;

  let snippets = empty ? [] : [
    { id: "n-1", connection_id: "s-web1", name: "Follow the queue", command: "tail -f storage/logs/worker.log", updated_at: ago(300) },
    { id: "n-2", connection_id: "s-web1", name: "Restart the workers", command: "php artisan queue:restart", updated_at: ago(300) },
    { id: "n-3", connection_id: null, name: "Disk space", command: "df -h --total | grep -v tmpfs", updated_at: ago(300) },
    { id: "n-4", connection_id: null, name: "Who is using memory", command: "ps aux --sort=-%mem | head -n 12", updated_at: ago(300) },
    { id: "n-5", connection_id: null, name: "Last errors of nginx", command: "sudo tail -n 50 /var/log/nginx/error.log", updated_at: ago(300) },
  ];
  let hosts = empty ? [] : [
    ["bastion.shop.example.com", 2222, "ssh-ed25519", "SHA256:Hq1nV8cYtR3mZxLbK5wJ0uEsGpD7oTiA9fXrN2vMkQe", 42000],
    ["web-1.shop.example.com", 22, "ssh-ed25519", "SHA256:p3KzXv9mQnT6cRwLbY1hJsUeG8oDfA5iN7tVrM0xWqE", 42000],
    ["web-2.shop.example.com", 22, "ssh-ed25519", "SHA256:s7RwYb4HdPzE6mXqTn9LK2vC0uJgF1oAiQ3xN8tVrMe", 39000],
    ["staging.shop.example.com", 22, "ssh-ed25519", "SHA256:N2vMkQeHq1nV8cYtR3mZxLbK5wJ0uEsGpD7oTiA9fXr", 21000],
    ["192.168.1.40", 22, "ecdsa-sha2-nistp256", "SHA256:oTiA5rMxN6vBJ2mXq0dVtR7sYbK4nHcW9pLfE3uGzQ8", 5200],
    ["garden.example.org", 22, "ssh-rsa", "SHA256:fE3uGzQ8oTiA5rMxN6vBJ2mXq0dVtR7sYbK4nHcW9pL", 90000],
  ].map(([host, port, algorithm, fingerprint, m]) => ({ host, port, algorithm, fingerprint, added_at: ago(m) }));

  // ── connecting ──
  const ask = {};
  const targetOf = (source) =>
    source.kind === "item" ? connections.find((c) => c.id === source.id) : source.kind === "draft" ? source.data : source;
  const keyOf = (c) => hosts.find((h) => h.host === c.host && h.port === c.port) ?? {
    host: c.host, port: c.port, algorithm: "ssh-ed25519", fingerprint: "SHA256:uGzQ8oTiA5rMxN6vBJ2mXq0dVtR7sYbK4nHcW9pLfE3" };
  const pace = shot.sshPace ?? 60;

  async function dial(source, attempt, say) {
    const target = targetOf(source);
    if (!target) throw fail("not_found", "This connection is not in the vault any more.");
    const way = [];
    for (let c = target; c; c = connections.find((o) => o.id === c.jump_id)) way.unshift(c);
    for (const [i, c] of way.entries()) {
      const last = i === way.length - 1;
      say({ event: "stage", stage: "reaching", host: c.host, port: c.port, via: way[i - 1]?.host ?? null });
      await wait(pace);
      if (last && mode === "slow") await wait(3600000);
      if (last && mode === "refused") {
        throw fail("refused", `${c.host} refuses connections on port ${c.port}. Check the port, and that SSH is running there.`);
      }
      const { host, port, algorithm, fingerprint } = keyOf(c);
      const key = { host, port, algorithm, fingerprint };
      if (last && (mode === "unknown" || mode === "changed") && !ask.trusted) {
        const known = mode === "changed"
          ? { algorithm, fingerprint: "SHA256:Xr7cK2vC0uJgF1oAiQ3xN8tVrMes7RwYb4HdPzE6mXq", revoked: false,
              source: { kind: "known_hosts", path: "~/.ssh/known_hosts", line: 14 } }
          : null;
        const presented = { ...key, fingerprint: "SHA256:uGzQ8oTiA5rMxN6vBJ2mXq0dVtR7sYbK4nHcW9pLfE3" };
        say({ event: "host_key", key: presented, known, problem: mode });
        throw mode === "changed"
          ? fail("host_key_changed", `The host key of ${c.host} has changed. Cipi did not connect.`)
          : fail("host_key_unknown", `${c.host} has a key nobody has accepted yet.`);
      }
      say({ event: "stage", stage: "recognised", key, known: { algorithm, fingerprint, revoked: false, source: { kind: "cipi" } } });
      say({ event: "stage", stage: "signing_in", host: c.host, username: c.username || "dev", method: "publickey" });
      await wait(pace);
      if (last && mode === "password") {
        say({ event: "stage", stage: "signing_in", host: c.host, username: c.username, method: "password" });
        const answers = await new Promise((resolve) => {
          ask[attempt] = resolve;
          say({ event: "question", question: { host: c.host, title: `Password for ${c.username}@${c.host}`,
            instructions: "None of your keys is accepted there.", prompts: [{ label: "Password:", hidden: true }] } });
        });
        if (!answers) throw fail("cancelled", "Cancelled.");
      }
      say({ event: "stage", stage: "signed_in", host: c.host });
    }
    return target;
  }

  // ── terminals ──
  const c = (code, text) => `\u001b[${code}m${text}\u001b[0m`;
  const sessions = {};
  const shells = {};
  const encoder = new TextEncoder();
  const ls = [
    "total 412",
    `drwxr-xr-x 14 shop shop   4096 Nov 27 09:12 ${c("1;34", "app")}`,
    `-rwxr-xr-x  1 shop shop   1686 Nov 03 16:40 ${c("1;32", "artisan")}`,
    `drwxr-xr-x  3 shop shop   4096 Nov 27 09:12 ${c("1;34", "bootstrap")}`,
    "-rw-r--r--  1 shop shop   2241 Nov 26 18:22 composer.json",
    "-rw-r--r--  1 shop shop 318844 Nov 26 18:22 composer.lock",
    `drwxr-xr-x  2 shop shop   4096 Nov 20 11:05 ${c("1;34", "config")}`,
    `lrwxrwxrwx  1 shop shop     32 Nov 27 09:12 ${c("1;36", "storage")} -> ${c("1;34", "/home/shop/shared/storage")}`,
  ].join("\r\n");
  const REPLIES = {
    ls, "ls -la": ls, "ls -l": ls,
    uptime: " 11:03:20 up 64 days,  3:12,  2 users,  load average: 0.42, 0.38, 0.35",
    "git log --oneline -3": `${c("33", "8f2c1ab")} ${c("36", "(HEAD -> main, tag: v4.12.0)")} Speed up the cart totals\r\n${c("33", "51d09e7")} Retry a webhook that timed out\r\n${c("33", "0ab74c2")} Show stock on the product page`,
    "php artisan queue:monitor redis:default": `\r\n  Queue name ${c("90", "......................................")} Size / Status\r\n  [redis] default ${c("90", "................................")} [3] ${c("32;1", "OK")}\r\n`,
    "df -h --total | grep -v tmpfs": "Filesystem      Size  Used Avail Use% Mounted on\r\n/dev/sda1        78G   31G   44G  42% /\r\n/dev/sdb1       196G   88G   99G  48% /home\r\ntotal           274G  119G  143G  46% -",
    "php artisan queue:restart": `\r\n  ${c("44;37", " INFO ")} Broadcasting queue restart signal.\r\n`,
    whoami: "cipi",
  };
  const promptOf = (t) => `${c("1;32", `${t.username || "dev"}@${t.host.split(".")[0]}`)}:${c("1;34", "~/current")}$ `;
  const HISTORY = ["uptime", "ls -la", "git log --oneline -3", "php artisan queue:monitor redis:default"];

  function shellFor(session, output) {
    const id = `sh-${Object.keys(shells).length + 1}`;
    const target = sessions[session] ?? connections[0];
    const print = (text) => output.onmessage(encoder.encode(text).buffer);
    const prompt = promptOf(target);
    let line = "";
    const run = (cmd) => {
      if (!cmd) return "";
      if (cmd === "clear") return "\u001b[2J\u001b[H";
      return `${REPLIES[cmd] ?? `-bash: ${cmd.split(" ")[0]}: command not found`}\r\n`;
    };
    shells[id] = (text) => {
      for (const ch of text.replace(/\u001b\[20[01]~/g, "")) {
        if (ch === "\r") {
          const cmd = line.trim();
          line = "";
          print("\r\n");
          if (cmd === "exit") output.onmessage({ event: "exit", status: 0, signal: null });
          else print(run(cmd) + prompt);
        } else if (ch === "\u007f") {
          if (line) print("\b \b");
          line = line.slice(0, -1);
        } else if (ch >= " ") {
          line += ch;
          print(ch);
        }
      }
    };
    setTimeout(() => {
      print(`\u001b]0;${target.username || "dev"}@${target.host.split(".")[0]}: ~/current\u0007`);
      print("Welcome to Ubuntu 24.04.3 LTS (GNU/Linux 6.8.0-49-generic x86_64)\r\n\r\n");
      print(`  Managed with ${c("1;32", "Cipi")}.  7 apps, PHP 8.4, MariaDB 11.4\r\n\r\nLast login: Fri Nov 27 09:12:44 2026 from 203.0.113.24\r\n`);
      if (!shot.sshBare) for (const cmd of HISTORY) print(prompt + cmd + "\r\n" + run(cmd));
      print(prompt);
      if (mode === "lost") {
        setTimeout(() => {
          const reason = "The server stopped answering.";
          output.onmessage({ event: "lost", reason });
          sessions[`${session}:say`]?.({ event: "closed", reason });
        }, 300);
      }
    }, 20);
    return id;
  }

  // ── files ──
  const file = (name, size, minutes, mode_ = 0o644, extra = {}) =>
    ({ name, kind: "file", size, modified: ago(minutes), mode: mode_, owner: "shop", group: "shop", link: null, ...extra });
  const folder = (name, minutes, extra = {}) => file(name, 4096, minutes, 0o755, { kind: "folder", ...extra });
  const tree = {
    "/home/shop/current": [
      folder("app", 111), folder("bootstrap", 111), folder("config", 9900), folder("database", 14000), folder("public", 111),
      folder("resources", 1500), folder("routes", 1500), folder("tests", 14000), folder("vendor", 111, { mode: 0o755 }),
      file("storage", 32, 111, 0o777, { kind: "link", link: { target: "/home/shop/shared/storage", kind: "folder" } }),
      file(".env", 1892, 5200, 0o600, { kind: "link", link: { target: "/home/shop/shared/.env", kind: "file" } }),
      file(".gitignore", 286, 34000), file("artisan", 1686, 34000, 0o755), file("composer.json", 2241, 990), file("composer.lock", 318844, 990),
      file("package.json", 812, 20000), file("phpunit.xml", 1204, 60000), file("README.md", 4120, 60000), file("vite.config.js", 402, 60000),
      file("shop-2026-11-26.sql.gz", 48211456, 660), file("old-link", 12, 660, 0o777, { kind: "link", link: { target: "../gone", kind: null } }),
    ],
    "/home/shop/current/config": [
      file("app.php", 4263, 9900), file("cache.php", 3481, 60000), file("database.php", 6102, 9900), file("queue.php", 3812, 9900), file("services.php", 1035, 60000),
    ],
    "/home/shop": [folder("current", 111), folder("releases", 111), folder("shared", 14000), file(".bashrc", 3771, 90000), file("deploy.log", 88211, 111)],
    "/home/shop/current/tests": [],
  };
  const TEXT = `{
    "name": "acme/shop",
    "type": "project",
    "require": {
        "php": "^8.3",
        "laravel/framework": "^12.0",
        "laravel/horizon": "^5.30",
        "league/flysystem-aws-s3-v3": "^3.29",
        "spatie/laravel-permission": "^6.10"
    },
    "require-dev": {
        "larastan/larastan": "^3.0",
        "pestphp/pest": "^3.7"
    },
    "scripts": {
        "post-deploy": [
            "@php artisan migrate --force",
            "@php artisan optimize",
            "@php artisan queue:restart"
        ]
    }
}
`;
  let saves = 0;

  async function transfer(job, progress) {
    const upload = job.kind === "upload";
    const total = job.kind === "delete" ? 0 : upload ? 73400320 : 48211456;
    const files = job.kind === "delete" ? 214 : upload ? 38 : 1;
    const steps = shot.sshHold ? 11 : 20;
    for (let i = 0; i <= steps; i++) {
      progress.onmessage({
        files, files_done: Math.floor((files * i) / 20), bytes: total, bytes_done: Math.round((total * i) / 20), skipped: 0, failed: 0,
        current: "public/build/assets/app-4f1c9e2b.js", failures: [], state: i === 20 ? "done" : "running", problem: null,
      });
      await wait(40);
    }
  }

  let count = 0;
  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    vault_status: () => ({ state: "open", protection: "system", key_store: "keychain" }),
    vault_contents: () => ({ projects: empty ? [] : projects, items }),
    vault_item: ({ id }) => {
      const summary = items.find((i) => i.id === id);
      const found = connections.find((o) => o.id === id);
      const auth = !found ? null
        : found.method === "key" ? { method: "key", key_id: found.key_id }
        : found.method === "password" ? { method: "password", password: "" }
        : found.method === "key_file" ? { method: "key_file", path: found.key_path, passphrase: "" }
        : { method: "agent" };
      return { ...summary, notes: "", data: found ? { kind: "ssh", host: found.host, port: found.port, username: found.username, auth,
        jump_id: found.jump_id, directory: found.directory, startup_command: found.startup_command, environment: found.environment } : { kind: "ssh_key" } };
    },
    vault_save_item: ({ draft }) => draft.id ?? "s-web1",

    ssh_book: () => ({
      connections: empty ? [] : connections, keys: empty ? [] : keys, known_hosts: hosts, snippets,
      known_hosts_file: empty ? 0 : 23, local_user: "dev",
    }),
    ssh_ways_in: () => ({
      agent: [{ comment: "dev@laptop", algorithm: "ssh-ed25519", fingerprint: "SHA256:aa" }, { comment: "yubikey", algorithm: "ecdsa-sha2-nistp256", fingerprint: "SHA256:bb" }],
      files: [
        { path: "~/.ssh/id_ed25519", locked: false, algorithm: "ssh-ed25519", fingerprint: "SHA256:Zk3v1r7mPq0cYtXh2oWbNfE5sLuJ8aKdGiR4xT9VnQw" },
        { path: "~/.ssh/nas_ed25519", locked: true, algorithm: "ssh-ed25519", fingerprint: "SHA256:cc" },
      ],
    }),
    ssh_config_hosts: () => [
      { alias: "shop-staging", host: "staging.shop.example.com", port: 22, username: "cipi", key_file: "~/.ssh/id_ed25519", jump: [], saved: true },
      { alias: "analytics", host: "analytics.example.com", port: 22, username: "ubuntu", key_file: null, jump: ["shop-bastion"], saved: false },
      { alias: "shop-bastion", host: "bastion.shop.example.com", port: 2222, username: "jump", key_file: null, jump: [], saved: false },
      { alias: "router", host: "192.168.1.1", port: 22, username: "root", key_file: "~/.ssh/nas_ed25519", jump: [], saved: false },
    ],
    ssh_config_import: ({ aliases }) => aliases.length,
    ssh_generate_key: async () => { await wait(200); return "k-ci"; },
    ssh_import_key: async () => { await wait(200); return "k-ci"; },
    ssh_install_key: async ({ source, attempt, events }) => { await dial(source, attempt, (e) => events.onmessage(e)); return "added"; },
    ssh_trust_host: () => { ask.trusted = true; return null; },
    ssh_forget_host: ({ host, port }) => { hosts = hosts.filter((h) => h.host !== host || h.port !== port); return null; },
    ssh_save_snippet: ({ snippet }) => {
      const id = snippet.id || `n-${++count + 10}`;
      snippets = [...snippets.filter((s) => s.id !== id), { ...snippet, id }];
      return id;
    },
    ssh_delete_snippet: ({ id }) => { snippets = snippets.filter((s) => s.id !== id); return null; },

    ssh_connect: async ({ source, attempt, events }) => {
      const say = (e) => events.onmessage(e);
      const id = `session-${++count}`;
      sessions[id] = await dial(source, attempt, say);
      sessions[`${id}:say`] = say;
      return id;
    },
    ssh_test: async ({ source, attempt, events }) => { await dial(source, attempt, (e) => events.onmessage(e)); return null; },
    ssh_answer: ({ attempt, answers }) => { ask[attempt]?.(answers); return null; },
    ssh_cancel: () => null,
    ssh_disconnect: () => null,
    ssh_disconnect_all: () => null,

    ssh_shell_open: ({ session, output }) => shellFor(session, output),
    ssh_shell_write: ({ shell, text }) => { shells[shell]?.(text); return null; },
    ssh_shell_resize: () => null,
    ssh_shell_ack: () => null,
    ssh_shell_close: () => null,

    ssh_files_list: async ({ path }) => {
      const at = path ?? "/home/shop/current";
      if (mode === "locked" && path) throw fail("denied", `You may not read ${at}. The user cipi has no permission.`);
      return {
        path: at, truncated: false, home: "/home/shop", space: [106300440576, 210453397504],
        entries: (tree[at] ?? [folder("example", 5000), file("notes.txt", 812, 5000)]).map((e) => ({ ...e, path: `${at}/${e.name}` })),
      };
    },
    ssh_files_create: ({ path, folder: isFolder }) => {
      const at = path.replace(/\/[^/]*$/, "");
      const name = path.split("/").pop();
      tree[at]?.push(isFolder ? folder(name, 0) : file(name, 0, 0));
      return null;
    },
    ssh_files_rename: ({ from, to }) => {
      const at = from.replace(/\/[^/]*$/, "");
      const found = tree[at]?.find((e) => e.name === from.split("/").pop());
      if (found) found.name = to.split("/").pop();
      return null;
    },
    ssh_files_mode: () => null,
    ssh_files_read: ({ path }) =>
      /\.(gz|zip|png)$/.test(path) ? { kind: "binary", size: 48211456 } : { kind: "text", path, text: TEXT, version: "v1", line_ends: "lf" },
    ssh_files_write: ({ version }) => {
      if (mode === "conflict" && version && saves++ === 0) throw fail("changed", "This file changed on the server after you opened it.");
      return "v2";
    },
    ssh_files_taken: ({ names }) => (shot.sshTaken ? names : []),
    ssh_local_taken: ({ names }) => (shot.sshTaken ? names : []),
    ssh_transfer_start: ({ job, progress }) => { void transfer(job, progress); return `t-${++count}`; },
    ssh_transfer_cancel: () => null,
  };
})();
