import { describe, expect, it, vi } from "vitest";

import { IpcError } from "@/ipc/client";
import type { AddableServiceType, ServiceStatus, SiteEntry } from "@/ipc/types";

import { constants } from "../env/wpConfig";
import { applyAll, Setup, type Tools } from "./apply";
import { choicesFor, currentDatabase, engines, mailPlugin, planOf, type Choices, type Facts, type StepId } from "./plan";

const service = (type: string, port: number, extra: Partial<ServiceStatus> = {}): ServiceStatus =>
  ({ service: type, type_id: type, display_name: type, installed_versions: ["11.4.9"], selected_version: "11.4.9", state: "running", pid: 1, listen: null, port, enabled: true, supports_databases: type !== "redis", ...extra }) as ServiceStatus;
const addable = (type_id: string, available_versions: string[], port: number): AddableServiceType =>
  ({ type_id, display_name: type_id, multiplicity: "single", requires_site: false, requires_version: true, already_installed: false, available_versions, default_port: port, suggested_port: port }) as AddableServiceType;

function facts(framework: SiteEntry["framework"], change: Partial<Facts> = {}): Facts {
  return {
    site: { name: "my-shop", document_root: "/srv/my-shop", php: "8.4", secure: false, kind: "linked", framework } as SiteEntry,
    urlWhen: (secure) => `http${secure ? "s" : ""}://my-shop.test`,
    folders: { "": [] },
    files: {},
    services: [service("mariadb", 3306)],
    addable: [addable("postgres", ["9.6.2", "17.7", "18.1"], 5432), addable("redis", ["7.4.7", "8.2.3"], 6379)],
    databases: { mariadb: ["other"] },
    mail: { enabled: true, port: 2525, listening: true, count: 0 },
    processes: [],
    wordpress: null,
    ...change,
  };
}
const EXAMPLE = "APP_NAME=Laravel\nAPP_ENV=local\nAPP_KEY=\nAPP_URL=http://localhost\n\nDB_CONNECTION=sqlite\nDB_DATABASE=laravel\n\nQUEUE_CONNECTION=database\nMAIL_MAILER=log\n";
const laravel = (change: Partial<Facts> = {}): Facts =>
  facts("laravel", {
    folders: { "": ["composer.json", "package.json", "pnpm-lock.yaml"], vendor: [], "database/migrations": ["0001_01_01_000002_create_jobs_table.php"], "storage/app": ["public"], public: ["index.php"] },
    files: { ".env.example": EXAMPLE, "composer.json": JSON.stringify({ require: { "laravel/framework": "^12" } }), "package.json": JSON.stringify({ scripts: { dev: "vite", build: "vite build" } }), "routes/console.php": "<?php\n// Schedule::command('x')->daily();\n" },
    ...change,
  });

/** A computer that does as it is told, and remembers it. */
function computer(has: Record<string, string>, change: Partial<Tools> = {}) {
  const files = new Map(Object.entries(has));
  const did: string[] = [];
  const tools: Tools = {
    run: async (command) => (did.push(command.join(" ")), 0),
    read: async (path) => (files.has(path) ? { text: files.get(path) ?? "", stamp: "1" } : null),
    write: async (path, text, stamp) => {
      if (stamp === null && files.has(path)) throw new Error("it is there");
      files.set(path, text);
    },
    startService: async (s) => void did.push(`start ${s}`),
    addService: async (type, version, port) => (did.push(`add ${type} ${version} ${port}`), type),
    databases: async () => ["other"],
    createDatabase: async (s, name) => void did.push(`create ${name} on ${s}`),
    setSecure: async () => void did.push("https"),
    addProcess: async (p) => void did.push(`process ${p.name} (${p.mode}): ${p.command}`),
    setAutoLogin: async (user) => void did.push(`sign in as ${user}`),
    catchMail: async () => void did.push("catch mail"),
    install: async (tool) => void did.push(`install ${tool}`),
    reverbSettings: async () => ({ REVERB_PORT: "8080" }),
    say: () => undefined,
    ...change,
  };
  return { files, did, tools };
}
async function setUp(f: Facts, pc = computer(f.files), choices: Partial<Choices> = {}) {
  const outcomes: Partial<Record<StepId, string>> = {};
  const well = await applyAll(planOf(f).filter((s) => s.on), new Setup(f, { ...choicesFor(f), ...choices }, pc.tools, f.site.secure), (id, outcome, error) => {
    outcomes[id] = error ?? outcome;
  });
  return { ...pc, outcomes, well };
}
const ticked = (f: Facts): StepId[] => planOf(f).filter((s) => s.on).map((s) => s.id);

describe("a Laravel app just cloned", () => {
  it("needs about everything, in an order that works", () => {
    expect(ticked(laravel())).toEqual(["packages", "settings", "https", "database", "tables", "mail", "queue", "storage", "frontend"]);
    expect(planOf(laravel()).find((s) => s.id === "schedule")).toMatchObject({ on: false, state: "todo" });
  });

  it("is ready at the end", async () => {
    const f = laravel();
    const { did, files, well } = await setUp(f);
    expect(well).toBe(true);
    expect(did).toEqual([
      "composer install --no-interaction --no-progress",
      "https",
      "create my_shop on mariadb",
      "php artisan migrate --force --no-interaction",
      "process queue (on_request): php artisan queue:work",
      "php artisan storage:link",
      "pnpm install",
      "pnpm run build",
    ]);
    const env = files.get(".env") ?? "";
    expect(env).toMatch(/^APP_KEY="?base64:/m);
    for (const line of ["APP_URL=https://my-shop.test", "DB_CONNECTION=mysql", "DB_PORT=3306", "DB_DATABASE=my_shop", "DB_USERNAME=root", "MAIL_MAILER=smtp", "MAIL_PORT=2525", "QUEUE_CONNECTION=database"]) expect(env).toContain(`${line}\n`);

    const after = laravel({
      files: { ...f.files, ".env": env },
      site: { ...f.site, secure: true },
      databases: { mariadb: ["my_shop"] },
      folders: { ...f.folders, "": [...(f.folders[""] ?? []), "node_modules"], vendor: ["autoload.php"], public: ["index.php", "storage", "build"] },
      processes: [{ name: "queue", command: "php artisan queue:work", kind: "daemon", mode: "on_request", stop_signal: "term" }],
    });
    expect(ticked(after)).toEqual([]);
  });

  it("goes on after a failure with what does not need it", async () => {
    const f = laravel();
    const pc = computer(f.files, { createDatabase: () => Promise.reject(new Error("no room")) });
    const { outcomes, well } = await setUp(f, pc);
    expect(well).toBe(false);
    expect(outcomes).toMatchObject({ database: "no room", tables: "skipped", queue: "skipped", mail: "done", frontend: "done" });
  });

  it("brings Composer when it is missing", async () => {
    const run = vi.fn().mockRejectedValueOnce(new IpcError("no composer", "missing")).mockResolvedValue(0);
    const f = laravel();
    const { did, outcomes } = await setUp(f, computer(f.files, { run }));
    expect(did[0]).toBe("install composer");
    expect(outcomes.packages).toBe("done");
  });
});

describe("the database", () => {
  it("is left alone when it is on another computer", async () => {
    const f = laravel({ files: { ...laravel().files, ".env": "APP_KEY=x\nDB_CONNECTION=mysql\nDB_HOST=db.acme.example\nDB_DATABASE=live\n" } });
    expect(ticked(f)).not.toContain("database");
    expect(ticked(f)).not.toContain("tables");
    const pc = computer(f.files);
    await expect(new Setup(f, choicesFor(f), pc.tools, false).apply("tables")).rejects.toThrow("live on db.acme.example");
    expect(pc.did).toEqual([]);
  });
  it("takes the place of a container", () => {
    const f = laravel({ files: { ...laravel().files, ".env": "APP_KEY=x\nDB_CONNECTION=pgsql\nDB_HOST=pgsql\nDB_PORT=5432\nDB_DATABASE=shop\n" } });
    expect(ticked(f)).toContain("database");
    expect(choicesFor(f)).toMatchObject({ engine: "add:postgres", database: "shop" });
  });
  it("keeps the name the settings have, not the one every project has", () => {
    expect(choicesFor(laravel({ files: { ".env": "DB_CONNECTION=mysql\nDB_DATABASE=laravel\n" } })).database).toBe("my_shop");
    expect(choicesFor(laravel({ files: { ".env": "DB_CONNECTION=mysql\nDB_DATABASE=orders\n" } })).database).toBe("orders");
  });
  it("offers what is there first, then what can be installed, newest version", () => {
    expect(engines(laravel()).map((e) => [e.id, e.version])).toEqual([["mariadb", "11.4.9"], ["add:postgres", "18.1"], ["sqlite", null]]);
    expect(engines(facts("wordpress")).map((e) => e.id)).toEqual(["mariadb"]);
  });
  it("becomes a file when asked, with no name left behind", async () => {
    const { files, did } = await setUp(laravel(), undefined, { engine: "sqlite" });
    expect(files.get("database/database.sqlite")).toBe("");
    expect(files.get(".env")).toContain("DB_CONNECTION=sqlite\n");
    expect(files.get(".env")).not.toContain("DB_DATABASE");
    expect(did.some((d) => d.startsWith("create"))).toBe(false);
  });
  it("is read from a Symfony address, and written where Git does not look", async () => {
    const f = facts("symfony", { files: { ".env": 'DATABASE_URL="postgresql://app:secret@127.0.0.1:5432/app?serverVersion=16"\n' }, folders: { "": [], migrations: ["Version1.php"] } });
    expect(currentDatabase(f)).toEqual({ type: "postgres", host: "127.0.0.1", port: 5432, name: "app" });
    const { files } = await setUp(f, undefined, { engine: "mariadb" });
    expect(files.get(".env.local")).toContain('DATABASE_URL="mysql://root@127.0.0.1:3306/app?serverVersion=11.4.9-MariaDB&charset=utf8mb4"');
    expect(files.get(".env")).toBe(f.files[".env"]);
  });
  it("forgets cached settings before Artisan reads them", async () => {
    const f = laravel();
    f.folders["bootstrap/cache"] = ["config.php"];
    const { did } = await setUp(f);
    expect(did.filter((d) => d.includes("config:clear"))).toHaveLength(1);
    expect(did.indexOf("php artisan config:clear")).toBeLessThan(did.findIndex((d) => d.includes("migrate")));
  });
});

const SAMPLE = `<?php
define( 'DB_NAME', 'database_name_here' );
define( 'DB_USER', 'username_here' );
define( 'DB_PASSWORD', 'password_here' );
define( 'DB_HOST', 'localhost' );
define( 'AUTH_KEY', 'put your unique phrase here' );
define( 'WP_DEBUG', false );

/* That's all, stop editing! Happy publishing. */
require_once ABSPATH . 'wp-settings.php';
`;

describe("WordPress", () => {
  it("is installed from nothing", async () => {
    const f = facts("wordpress", { files: { "wp-config-sample.php": SAMPLE } });
    expect(ticked(f)).toEqual(["https", "database", "wordpress", "mail", "schedule", "login", "debug"]);
    const { did, files } = await setUp(f);
    const config = Object.fromEntries(constants(files.get("wp-config.php") ?? "").map((c) => [c.key, c.value]));
    expect(config).toMatchObject({ DB_NAME: "my_shop", DB_USER: "root", DB_PASSWORD: "", DB_HOST: "127.0.0.1:3306", WP_ENVIRONMENT_TYPE: "local", DISABLE_WP_CRON: "true", WP_DEBUG: "true", WP_DEBUG_DISPLAY: "false" });
    expect(config.AUTH_KEY).toHaveLength(64);
    expect(files.get("wp-content/mu-plugins/cipi-mail.php")).toBe(mailPlugin(2525));
    expect(did).toContain("wp core install --url=https://my-shop.test --title=My shop --admin_user=admin --admin_password=password --admin_email=admin@my-shop.test --skip-email");
    expect(did).toContain("process cron (on_request): while :; do wp cron event run --due-now; sleep 60; done");
    expect(did).toContain("sign in as admin");
  });

  it("gets the address of this computer after a copy of the real one", async () => {
    const config = SAMPLE.replace("database_name_here", "live_copy").replace("'localhost'", "'127.0.0.1:3306'");
    const f = facts("wordpress", { files: { "wp-config.php": config }, databases: { mariadb: ["live_copy"] }, wordpress: { installed: true, home: "https://www.acme.example", admins: ["editor"] } });
    expect(ticked(f)).toEqual(["https", "address", "mail", "schedule", "login", "debug"]);
    const { did } = await setUp(f, undefined, { reset: true });
    expect(did.filter((d) => d.includes("search-replace")).map((d) => d.split(" ").slice(2, 4))).toEqual([["https://www.acme.example", "https://my-shop.test"], ["http://www.acme.example", "https://my-shop.test"]]);
    expect(did).toContain("wp user update editor --user_pass=password --skip-email");
    expect(did).toContain("sign in as editor");
  });

  it("is found in a folder of its own", async () => {
    const f = facts("wordpress", { files: { "public/wp-config-sample.php": SAMPLE } });
    f.site.web_subpath = "public";
    const { did, files } = await setUp(f);
    expect(files.has("public/wp-config.php")).toBe(true);
    expect(did.filter((d) => d.startsWith("wp ")).every((d) => d.endsWith("--path=public"))).toBe(true);
  });
});

it("Redis and Horizon go together", async () => {
  const f = laravel();
  f.files["composer.json"] = JSON.stringify({ require: { "laravel/horizon": "^5" } });
  const { did, files } = await setUp(f);
  expect(did).toContain("add redis 8.2.3 6379");
  expect(did).toContain("process horizon (on_request): php artisan horizon");
  expect(files.get(".env")).toContain("QUEUE_CONNECTION=redis\n");
});
