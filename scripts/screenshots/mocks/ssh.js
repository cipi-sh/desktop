/*
 * Fixtures for SSH in the Vault area: see ../mock.js. `__SHOT.ssh` picks a
 * case: "unknown" and "changed" (host key), "password", "refused", "slow"
 * (stays connecting), "lost", "conflict" (saving a file), "locked" (a folder
 * that can't be read). `sshHold` stops transfers halfway, `sshTaken` finds
 * every name taken.
 *
 * The connections and the keys are the ones of ./vault.js. The terminals
 * answer: a few commands have a believable output, the rest is not found.
 */
(() => {
  const shot = globalThis.__SHOT || {};
  const mode = shot.ssh || "";
  const now = Math.floor(new Date(2026, 10, 27, 11, 3, 20).getTime() / 1000);
  const ago = (minutes) => now - minutes * 60;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const fail = (code, message) => Object.assign(new Error(message), { code });

  const empty = shot.vault === "empty";
  /** The vault's own items, from ./vault.js. */
  const items = (kind) => (globalThis.__VAULT?.items ?? []).filter((i) => i.data.kind === kind && !i.trashed_at);
  const connections = () =>
    items("ssh").map(({ id, data: { kind, auth, ...data } }) => ({
      id, ...data, method: auth.method, key_id: auth.key_id ?? null, key_path: auth.path ?? null,
    }));
  const keys = () =>
    items("ssh_key").map(({ id, data }) => ({
      id, algorithm: data.algorithm, fingerprint: data.fingerprint, public_key: data.public_key, has_passphrase: data.passphrase !== "",
      used_by: connections().filter((c) => c.key_id === id).map((c) => c.id),
    }));
  const web = () => globalThis.__VAULT?.ids.harbourWeb ?? "";

  /** `connection_id` is true for the bookshop's web server. */
  let snippets = empty ? [] : [
    { id: "n-1", connection_id: true, name: "Follow the queue", command: "tail -f storage/logs/worker.log", updated_at: ago(300) },
    { id: "n-2", connection_id: true, name: "Restart the workers", command: "php artisan queue:restart", updated_at: ago(300) },
    { id: "n-3", connection_id: null, name: "Disk space", command: "df -h --total | grep -v tmpfs", updated_at: ago(300) },
    { id: "n-4", connection_id: null, name: "Who is using memory", command: "ps aux --sort=-%mem | head -n 12", updated_at: ago(300) },
    { id: "n-5", connection_id: null, name: "Last errors of nginx", command: "sudo tail -n 50 /var/log/nginx/error.log", updated_at: ago(300) },
  ];
  let hosts = empty ? [] : [
    ["bastion.meadowclinic.example.com", 2222, "ssh-ed25519", "SHA256:Hq1nV8cYtR3mZxLbK5wJ0uEsGpD7oTiA9fXrN2vMkQe", 42000],
    ["web1.harbourbooks.example.com", 22, "ssh-ed25519", "SHA256:p3KzXv9mQnT6cRwLbY1hJsUeG8oDfA5iN7tVrM0xWqE", 42000],
    ["10.20.0.11", 22, "ssh-ed25519", "SHA256:s7RwYb4HdPzE6mXqTn9LK2vC0uJgF1oAiQ3xN8tVrMe", 39000],
    ["staging.harbourbooks.example.com", 22, "ssh-ed25519", "SHA256:N2vMkQeHq1nV8cYtR3mZxLbK5wJ0uEsGpD7oTiA9fXr", 21000],
    ["nas.home.example.com", 2202, "ecdsa-sha2-nistp256", "SHA256:oTiA5rMxN6vBJ2mXq0dVtR7sYbK4nHcW9pLfE3uGzQ8", 5200],
    ["vps.atlasrentals.example.com", 22, "ssh-rsa", "SHA256:fE3uGzQ8oTiA5rMxN6vBJ2mXq0dVtR7sYbK4nHcW9pL", 90000],
  ].map(([host, port, algorithm, fingerprint, m]) => ({ host, port, algorithm, fingerprint, added_at: ago(m) }));

  // ── connecting ──
  const ask = {};
  const targetOf = (source) =>
    source.kind === "item" ? connections().find((c) => c.id === source.id) : source.kind === "draft" ? source.data : source;
  const keyOf = (c) => hosts.find((h) => h.host === c.host && h.port === c.port) ?? {
    host: c.host, port: c.port, algorithm: "ssh-ed25519", fingerprint: "SHA256:uGzQ8oTiA5rMxN6vBJ2mXq0dVtR7sYbK4nHcW9pLfE3" };
  const pace = shot.sshPace ?? 60;

  async function dial(source, attempt, say) {
    const target = targetOf(source);
    if (!target) throw fail("not_found", "This connection is not in the vault any more.");
    const way = [];
    for (let c = target; c; c = connections().find((o) => o.id === c.jump_id)) way.unshift(c);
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
    `drwxr-xr-x 14 deploy deploy   4096 Nov 27 09:12 ${c("1;34", "app")}`,
    `-rwxr-xr-x  1 deploy deploy   1686 Nov 03 16:40 ${c("1;32", "artisan")}`,
    `drwxr-xr-x  3 deploy deploy   4096 Nov 27 09:12 ${c("1;34", "bootstrap")}`,
    "-rw-r--r--  1 deploy deploy   2241 Nov 26 18:22 composer.json",
    "-rw-r--r--  1 deploy deploy 318844 Nov 26 18:22 composer.lock",
    `drwxr-xr-x  2 deploy deploy   4096 Nov 20 11:05 ${c("1;34", "config")}`,
    `lrwxrwxrwx  1 deploy deploy     32 Nov 27 09:12 ${c("1;36", "storage")} -> ${c("1;34", "/var/www/harbour/shared/storage")}`,
  ].join("\r\n");
  const REPLIES = {
    ls, "ls -la": ls, "ls -l": ls,
    uptime: " 11:03:20 up 64 days,  3:12,  2 users,  load average: 0.42, 0.38, 0.35",
    "git log --oneline -3": `${c("33", "8f2c1ab")} ${c("36", "(HEAD -> main, tag: v4.12.0)")} Speed up the cart totals\r\n${c("33", "51d09e7")} Retry a webhook that timed out\r\n${c("33", "0ab74c2")} Show stock on the product page`,
    "php artisan queue:monitor redis:default": `\r\n  Queue name ${c("90", "......................................")} Size / Status\r\n  [redis] default ${c("90", "................................")} [3] ${c("32;1", "OK")}\r\n`,
    "df -h --total | grep -v tmpfs": "Filesystem      Size  Used Avail Use% Mounted on\r\n/dev/sda1        78G   31G   44G  42% /\r\n/dev/sdb1       196G   88G   99G  48% /home\r\ntotal           274G  119G  143G  46% -",
    "php artisan queue:restart": `\r\n  ${c("44;37", " INFO ")} Broadcasting queue restart signal.\r\n`,
    whoami: "deploy",
  };
  const promptOf = (t) => `${c("1;32", `${t.username || "dev"}@${t.host.split(".")[0]}`)}:${c("1;34", "~/current")}$ `;
  const HISTORY = ["uptime", "ls -la", "git log --oneline -3", "php artisan queue:monitor redis:default"];

  function shellFor(session, output) {
    const id = `sh-${Object.keys(shells).length + 1}`;
    const target = sessions[session] ?? connections()[0];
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
    ({ name, kind: "file", size, modified: ago(minutes), mode: mode_, owner: "deploy", group: "deploy", link: null, ...extra });
  const folder = (name, minutes, extra = {}) => file(name, 4096, minutes, 0o755, { kind: "folder", ...extra });
  const tree = {
    "/var/www/harbour/current": [
      folder("app", 111), folder("bootstrap", 111), folder("config", 9900), folder("database", 14000), folder("public", 111),
      folder("resources", 1500), folder("routes", 1500), folder("tests", 14000), folder("vendor", 111, { mode: 0o755 }),
      file("storage", 32, 111, 0o777, { kind: "link", link: { target: "/var/www/harbour/shared/storage", kind: "folder" } }),
      file(".env", 1892, 5200, 0o600, { kind: "link", link: { target: "/var/www/harbour/shared/.env", kind: "file" } }),
      file(".gitignore", 286, 34000), file("artisan", 1686, 34000, 0o755), file("composer.json", 2241, 990), file("composer.lock", 318844, 990),
      file("package.json", 812, 20000), file("phpunit.xml", 1204, 60000), file("README.md", 4120, 60000), file("vite.config.js", 402, 60000),
      file("books-2026-11-26.sql.gz", 48211456, 660), file("old-link", 12, 660, 0o777, { kind: "link", link: { target: "../gone", kind: null } }),
    ],
    "/var/www/harbour/current/config": [
      file("app.php", 4263, 9900), file("cache.php", 3481, 60000), file("database.php", 6102, 9900), file("queue.php", 3812, 9900), file("services.php", 1035, 60000),
    ],
    "/var/www/harbour": [folder("current", 111), folder("releases", 111), folder("shared", 14000), file(".bashrc", 3771, 90000), file("deploy.log", 88211, 111)],
    "/var/www/harbour/current/tests": [],
  };
  const TEXT = `{
    "name": "harbour/books",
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
    ssh_book: () => ({
      connections: connections(), keys: keys(), known_hosts: hosts,
      snippets: snippets.map((s) => (s.connection_id === true ? { ...s, connection_id: web() } : s)),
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
      { alias: "books-staging", host: "staging.harbourbooks.example.com", port: 22, username: "deploy", key_file: "~/.ssh/id_ed25519", jump: [], saved: true },
      { alias: "analytics", host: "analytics.example.com", port: 22, username: "ubuntu", key_file: null, jump: ["clinic"], saved: false },
      { alias: "clinic", host: "bastion.meadowclinic.example.com", port: 2222, username: "dev", key_file: null, jump: [], saved: false },
      { alias: "router", host: "192.168.1.1", port: 22, username: "root", key_file: "~/.ssh/nas_ed25519", jump: [], saved: false },
    ],
    ssh_config_import: ({ aliases }) => aliases.length,
    ssh_generate_key: async () => { await wait(200); return globalThis.__VAULT?.ids.keyDeploy; },
    ssh_import_key: async () => { await wait(200); return globalThis.__VAULT?.ids.keyDeploy; },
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
      const at = path ?? "/var/www/harbour/current";
      if (mode === "locked" && path) throw fail("denied", `You may not read ${at}. The user deploy has no permission.`);
      return {
        path: at, truncated: false, home: "/var/www/harbour", space: [106300440576, 210453397504],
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
