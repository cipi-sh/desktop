/**
 * What a site still needs to run on this computer, worked out from its files
 * and from what Cipi has. Nothing here changes anything: `apply.ts` does.
 */
import { parse } from "@/areas/servers/views/apps/env/text";
import { deriveDbName } from "@/composables/useWordPressStarter";
import type { AddableServiceType, MailStatus, ServiceStatus, SiteEntry, SiteProcessSpec } from "@/ipc/types";

import { packager } from "../code/runs";
import { adviceOn, MAIL_PORT } from "../env/advice";
import { constants } from "../env/wpConfig";

export type Kind = "laravel" | "wordpress" | "symfony" | "craft" | "other";

export interface Facts {
  site: SiteEntry;
  /** Where the site answers, with HTTPS or without. */
  urlWhen: (secure: boolean) => string;
  /** Names in the folders that were looked at, `""` being the site's own. */
  folders: Record<string, string[]>;
  /** The text of the files that matter, when they are there. */
  files: Record<string, string>;
  services: ServiceStatus[];
  addable: AddableServiceType[];
  /** By service, for those that answered. */
  databases: Record<string, string[]>;
  mail: MailStatus | undefined;
  processes: SiteProcessSpec[];
  /** What WP-CLI said, when WordPress has a configuration. */
  wordpress: { installed: boolean; home: string; admins: string[] } | null;
}

export type StepId =
  | "packages" | "settings" | "https" | "database" | "tables" | "wordpress" | "address" | "redis" | "mail" | "queue" | "schedule" | "realtime" | "storage" | "frontend" | "login" | "debug";

export interface Step {
  id: StepId;
  name: string;
  /** What is the matter, and what the step does about it. */
  text: string;
  state: "todo" | "done";
  /** Whether it is ticked before the user says anything. */
  on: boolean;
  /** Not run when one of these failed. */
  needs?: StepId[];
}

export interface Engine {
  id: string;
  /** mysql, mariadb, postgres or sqlite. */
  type: string;
  name: string;
  /** What choosing it does first. */
  note: "" | "starts it" | "installs it";
  service: string | null;
  version: string | null;
  port: number;
}

export interface Choices {
  engine: string;
  database: string;
  seed: boolean;
  title: string;
  user: string;
  password: string;
  email: string;
  /** Who a click on wp-admin signs in as. */
  admin: string;
  /** Gives that user `password` too. */
  reset: boolean;
  /** Workers and the scheduler run all the time, not only while the site is used. */
  always: boolean;
  frontend: "build" | "dev";
}

export const WORKER = /queue:(work|listen)|artisan horizon|messenger:consume/;
const SCHEDULER = /schedule:(work|run)|cron event run/;

export const typeOf = (s: ServiceStatus): string => s.type_id ?? s.service;
const SQL = ["mysql", "mariadb", "postgres"];
/** How the settings call an engine, and what it is. */
export const DRIVER: Record<string, string> = { mysql: "mysql", mariadb: "mariadb", pgsql: "postgres", postgresql: "postgres", postgres: "postgres", sqlite: "sqlite" };
/** What Sail and most Docker files call it: a name only containers know. */
export const CONTAINER = /^(mysql|mariadb|pgsql|postgres|db|database)$/;
export const HERE = /^(127\.0\.0\.1|localhost|::1|)$/;

export function kindOf(site: SiteEntry): Kind {
  if (site.framework === "laravel" || site.framework === "statamic") return "laravel";
  if (site.framework === "wordpress" || site.framework === "symfony" || site.framework === "craft") return site.framework;
  return "other";
}

/** Where WordPress is under the folder of the site: `""`, or `public/`. */
export const wpFolder = (facts: Facts): string => {
  const sub = facts.site.web_subpath?.replace(/^\.?\/|\/$/g, "");
  return sub ? `${sub}/` : "";
};
/** Which file the settings of this computer go to. */
export function settingsFile(facts: Facts): string {
  const kind = kindOf(facts.site);
  if (kind === "wordpress") return bedrock(facts) ? ".env" : `${wpFolder(facts)}wp-config.php`;
  return kind === "symfony" ? ".env.local" : ".env";
}
/** WordPress laid out as Bedrock has it: settings in `.env`, `web/app`. */
export const bedrock = (facts: Facts): boolean => "config/application.php" in facts.files;

const envOf = (text: string | undefined): Map<string, string> => new Map(parse(text ?? "").entries.map((e) => [e.key, e.value]));

/** The settings in force, whatever file they are in. */
export function settingsOf(facts: Facts): Map<string, string> {
  const file = settingsFile(facts);
  if (file.endsWith(".php")) return new Map(constants(facts.files[file] ?? "").map((c) => [c.key, c.value]));
  // Without a .env, its example is what it is about to become.
  if (file === ".env") return envOf(facts.files[".env"] ?? facts.files[".env.example"]);
  return new Map([...envOf(facts.files[".env"]), ...envOf(facts.files[file])]);
}

const json = (text: string | undefined): Record<string, unknown> => {
  try {
    return JSON.parse(text ?? "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
};
export function requires(facts: Facts, name: string): boolean {
  return name in ((json(facts.files["composer.json"]).require as object | undefined) ?? {});
}
export function scripts(facts: Facts): string[] {
  return Object.keys((json(facts.files["package.json"]).scripts as object | undefined) ?? {});
}
const has = (facts: Facts, folder: string, name: string): boolean => (facts.folders[folder] ?? []).includes(name);

export interface Current {
  type: string;
  host: string;
  port: number;
  name: string;
}

/** What an address like `mysql://user:password@host:3306/shop` leads to. */
export function fromUrl(text: string): Current | null {
  const found = /^([a-z0-9]+):\/\/(?:[^@/]*@)?([^:/?]*)(?::(\d+))?\/([^?]*)/i.exec(text);
  if (!found) return null;
  const type = DRIVER[(found[1] ?? "").toLowerCase()];
  return type ? { type, host: found[2] ?? "", port: Number(found[3]) || portOf(type), name: found[4] ?? "" } : null;
}
const portOf = (type: string): number => (type === "postgres" ? 5432 : 3306);

/** The database the settings name now, if they name one. */
export function currentDatabase(facts: Facts): Current | null {
  return settingsFile(facts) === ".env" && !(".env" in facts.files) ? null : namedDatabase(facts);
}
function namedDatabase(facts: Facts): Current | null {
  const s = settingsOf(facts);
  const kind = kindOf(facts.site);
  if (kind === "symfony") return fromUrl(s.get("DATABASE_URL") ?? "");
  if (kind === "wordpress") {
    const name = s.get("DB_NAME") ?? "";
    const [host = "", port] = (s.get("DB_HOST") ?? "localhost").split(":");
    return name && name !== "database_name_here" ? { type: "mysql", host, port: Number(port) || 3306, name } : null;
  }
  if (kind === "craft") {
    const type = DRIVER[s.get("CRAFT_DB_DRIVER") ?? ""];
    return type ? { type, host: s.get("CRAFT_DB_SERVER") ?? "", port: Number(s.get("CRAFT_DB_PORT")) || portOf(type), name: s.get("CRAFT_DB_DATABASE") ?? "" } : null;
  }
  if (kind !== "laravel") return null;
  const url = fromUrl(s.get("DB_URL") || s.get("DATABASE_URL") || "");
  if (url) return url;
  const type = DRIVER[s.get("DB_CONNECTION") ?? ""];
  if (!type) return null;
  return { type, host: type === "sqlite" ? "" : (s.get("DB_HOST") ?? "127.0.0.1"), port: Number(s.get("DB_PORT")) || portOf(type), name: s.get("DB_DATABASE") ?? "" };
}

const numbers = (v: string): number[] => v.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
const newest = (versions: readonly string[]): string | null =>
  [...versions].sort((a, b) => {
    const [x, y] = [numbers(a), numbers(b)];
    for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
    return 0;
  })[0] ?? null;

/** Every database the site can use, the readiest first. */
export function engines(facts: Facts): Engine[] {
  const kind = kindOf(facts.site);
  const wanted = kind === "wordpress" ? ["mysql", "mariadb"] : SQL;
  const here = facts.services.filter((s) => wanted.includes(typeOf(s)) && s.installed_versions.length > 0);
  const installed = here
    .sort((a, b) => Number(b.state === "running") - Number(a.state === "running"))
    .map((s): Engine => ({ id: s.service, type: typeOf(s), name: s.display_name, note: s.state === "running" ? "" : "starts it", service: s.service, version: s.selected_version, port: s.port }));
  const more = facts.addable
    .filter((a) => wanted.includes(a.type_id) && !a.already_installed && !here.some((s) => typeOf(s) === a.type_id) && a.available_versions.length > 0)
    .map((a): Engine => ({ id: `add:${a.type_id}`, type: a.type_id, name: a.display_name, note: "installs it", service: null, version: newest(a.available_versions), port: a.suggested_port ?? a.default_port }));
  const file: Engine[] = kind === "laravel" ? [{ id: "sqlite", type: "sqlite", name: "SQLite, a file of the project", note: "", service: null, version: null, port: 0 }] : [];
  return [...installed, ...more, ...file];
}

/** Whether the settings lead to a database on another computer: nothing here
 *  changes what is in it. */
export function isAway(current: Current | null): boolean {
  return current !== null && !HERE.test(current.host) && !CONTAINER.test(current.host);
}

/** The service behind `current`, when it is one of Cipi's. */
export function serviceOf(facts: Facts, current: Current | null): ServiceStatus | null {
  if (!current || !HERE.test(current.host)) return null;
  const mysql = current.type === "mysql" || current.type === "mariadb";
  return facts.services.find((s) => s.port === current.port && s.installed_versions.length > 0 && (mysql ? ["mysql", "mariadb"].includes(typeOf(s)) : typeOf(s) === current.type)) ?? null;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
export const isDatabaseName = (name: string): boolean => NAME.test(name);

export function choicesFor(facts: Facts): Choices {
  const all = engines(facts);
  const current = currentDatabase(facts);
  const ours = serviceOf(facts, current);
  // An example that says SQLite says nothing: it is how every app starts.
  const wanted = current ?? [namedDatabase(facts)].find((d) => d?.type !== "sqlite");
  const engine = all.find((e) => e.id === ours?.service) ?? all.find((e) => e.type === wanted?.type) ?? all[0];
  const named = wanted?.name ?? "";
  // "laravel" is what the example says: every project would share it.
  const database = isDatabaseName(named) && !(named === "laravel" && facts.site.name !== "laravel") ? named : deriveDbName(facts.site.name);
  const admins = facts.wordpress?.admins ?? [];
  return {
    engine: engine?.id ?? "",
    database,
    seed: false,
    title: facts.site.name.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()),
    user: "admin",
    password: "password",
    email: `admin@${facts.site.name}.test`,
    admin: facts.site.wp_auto_login_user ?? admins[0] ?? "admin",
    reset: false,
    always: false,
    frontend: "build",
  };
}

/** What to call the driver: Laravel has one for MariaDB only since 11. */
function connection(facts: Facts, type: string): string {
  if (type === "postgres") return "pgsql";
  return type === "mariadb" && !/['"]mariadb['"]\s*=>/.test(facts.files["config/database.php"] ?? "") ? "mysql" : type;
}

/** The settings that send the site to a database. Null takes one away. */
export function databaseSettings(facts: Facts, engine: Pick<Engine, "type" | "version" | "port">, name: string): Record<string, string | null> {
  const kind = kindOf(facts.site);
  const user = engine.type === "postgres" ? "postgres" : "root";
  const at = `127.0.0.1:${engine.port}`;
  if (kind === "wordpress") return { DB_NAME: name, DB_USER: user, DB_PASSWORD: "", DB_HOST: at, ...(bedrock(facts) ? { DATABASE_URL: null } : {}) };
  if (kind === "symfony") {
    const version = engine.version ?? "";
    // Doctrine refuses a MariaDB that is not in three parts.
    const server = engine.type === "mariadb" ? `${[...version.split("."), "0", "0"].slice(0, 3).join(".")}-MariaDB` : version;
    const scheme = engine.type === "postgres" ? "postgresql" : "mysql";
    return { DATABASE_URL: `${scheme}://${user}@${at}/${name}?${version ? `serverVersion=${server}&` : ""}charset=${engine.type === "postgres" ? "utf8" : "utf8mb4"}` };
  }
  if (kind === "craft") {
    return { CRAFT_DB_DRIVER: engine.type === "postgres" ? "pgsql" : "mysql", CRAFT_DB_SERVER: "127.0.0.1", CRAFT_DB_PORT: String(engine.port), CRAFT_DB_DATABASE: name, CRAFT_DB_USER: user, CRAFT_DB_PASSWORD: "" };
  }
  const urls = { DB_URL: null, DATABASE_URL: null };
  if (engine.type === "sqlite") return { DB_CONNECTION: "sqlite", DB_DATABASE: null, DB_HOST: null, DB_PORT: null, DB_USERNAME: null, DB_PASSWORD: null, ...urls };
  return { DB_CONNECTION: connection(facts, engine.type), DB_HOST: "127.0.0.1", DB_PORT: String(engine.port), DB_DATABASE: name, DB_USERNAME: user, DB_PASSWORD: "", ...urls };
}

/** The settings that send mail to Cipi. */
export function mailSettings(facts: Facts): Record<string, string | null> {
  const port = String(facts.mail?.port ?? MAIL_PORT);
  const kind = kindOf(facts.site);
  if (kind === "symfony") return { MAILER_DSN: `smtp://127.0.0.1:${port}` };
  if (kind !== "laravel") return {};
  const s = settingsOf(facts);
  return {
    MAIL_MAILER: "smtp", MAIL_HOST: "127.0.0.1", MAIL_PORT: port, MAIL_USERNAME: "null", MAIL_PASSWORD: "null",
    ...(s.get("MAIL_ENCRYPTION") ? { MAIL_ENCRYPTION: "null" } : {}),
    ...(s.get("MAIL_SCHEME") ? { MAIL_SCHEME: "null" } : {}),
    ...(s.get("MAIL_URL") ? { MAIL_URL: null } : {}),
  };
}

/** The settings of WordPress on a computer where someone works on it. */
export const debugSettings = (facts: Facts): Record<string, string> =>
  bedrock(facts) ? { WP_ENV: "development", WP_ENVIRONMENT_TYPE: "local" } : { WP_ENVIRONMENT_TYPE: "local", WP_DEBUG: "true", WP_DEBUG_LOG: "true", WP_DEBUG_DISPLAY: "false" };

export const MAIL_PLUGIN = "cipi-mail.php";
/** Sends the mail of WordPress to Cipi, and only on this computer: should the
 *  file reach a server with the rest, it does nothing there. */
export const mailPlugin = (port: number): string => `<?php
/**
 * Plugin Name: Mail to Cipi for desktop
 * Description: On your computer, mail is caught by Cipi for desktop instead of leaving. Anywhere else this does nothing.
 */

if ( 'local' !== wp_get_environment_type() ) {
	return;
}

add_action(
	'phpmailer_init',
	static function ( $mailer ) {
		$mailer->isSMTP();
		$mailer->Host        = '127.0.0.1';
		$mailer->Port        = ${port};
		$mailer->SMTPAuth    = false;
		$mailer->SMTPSecure  = '';
		$mailer->SMTPAutoTLS = false;
	},
	PHP_INT_MAX
);
`;
export const mailPluginPath = (facts: Facts): string => `${bedrock(facts) ? "web/app/" : `${wpFolder(facts)}wp-content/`}mu-plugins/${MAIL_PLUGIN}`;

export const USES_REDIS = ["CACHE_STORE", "CACHE_DRIVER", "SESSION_DRIVER", "QUEUE_CONNECTION", "BROADCAST_CONNECTION"];

/** How the jobs are kept: what the settings say, or what the app can do. */
export function queueConnection(facts: Facts): string {
  const set = settingsOf(facts).get("QUEUE_CONNECTION") ?? "";
  if (requires(facts, "laravel/horizon")) return "redis";
  return set && set !== "sync" && set !== "null" ? set : "database";
}
export const jobsTable = (facts: Facts): boolean => (facts.folders["database/migrations"] ?? []).some((n) => /jobs_table|create_jobs/.test(n));

const COMMENT = /\/\*[\s\S]*?\*\/|^\s*(\/\/|#).*$/gm;
export function hasTasks(facts: Facts): boolean {
  return ["routes/console.php", "app/Console/Kernel.php", "bootstrap/app.php"].some((path) => /Schedule::|\$schedule->|->(everyMinute|hourly|daily|weekly|cron)\b/.test((facts.files[path] ?? "").replace(COMMENT, "")));
}
const FIXES: Record<string, string> = { APP_KEY: "a key of its own", APP_URL: "the address of this site", APP_ENV: "local as its environment" };
const listed = (parts: string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : (parts[0] ?? ""));
const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The steps for a site, in the order they run. */
export function planOf(facts: Facts): Step[] {
  const kind = kindOf(facts.site);
  const { site } = facts;
  const file = settingsFile(facts);
  const s = settingsOf(facts);
  const steps: Step[] = [];
  const add = (id: StepId, name: string, done: string | false | undefined, text: string, on = true, needs: StepId[] = []): void => {
    steps.push({ id, name, text: done || text, state: done ? "done" : "todo", on: !done && on, needs });
  };

  if ("composer.json" in facts.files && "require" in json(facts.files["composer.json"])) {
    add("packages", "PHP packages", has(facts, "vendor", "autoload.php") && "They are installed.", "The vendor folder is not there. composer install brings them.");
  }
  if (kind === "laravel") {
    const wrong = adviceOn(facts.files[".env"] ?? "", facts.urlWhen(site.secure), facts.mail?.port).filter((a) => !a.key.startsWith("MAIL_"));
    const ready = ".env" in facts.files && wrong.length === 0 && s.get("APP_KEY");
    add(
      "settings", "App settings", ready ? "The key, the address and the environment are right." : false,
      ".env" in facts.files ? `The .env gets ${listed((wrong.length ? wrong.map((a) => a.key) : ["APP_KEY"]).map((k) => FIXES[k] ?? k))}.` : "There is no .env: it is made from .env.example, with a key and the address of this site.",
      true, ["packages"],
    );
  }
  add("https", "HTTPS", site.secure ? "The site is on HTTPS, with a certificate your browser trusts." : false, "Serves it on HTTPS, as it will be online, with a certificate your browser trusts.");

  const current = currentDatabase(facts);
  const ours = serviceOf(facts, current);
  const exists = current?.type === "sqlite" ? has(facts, "database", "database.sqlite") : !!ours && (facts.databases[ours.service] ?? []).includes(current?.name ?? "");
  const away = isAway(current);
  const wpReady = kind !== "wordpress" || file in facts.files;
  add(
    "database", "Database", exists && wpReady && (current?.type === "sqlite" ? "It uses the SQLite file of the project." : `It uses ${current?.name} on ${ours?.display_name}.`),
    away && current ? `It uses ${current.name} on ${current.host}, not on this computer. Turn this on to have one here instead.`
      : kind === "other" ? "Makes an empty database for it. What to write in its settings is shown once it is there."
      : ours?.state === "stopped" ? `${ours.display_name} is stopped. It is started, and the database made if it is missing.`
      : current && CONTAINER.test(current.host) ? `The settings lead to ${current.host}, a container of Docker. One is made here instead, and ${file} set to use it.`
      : current && current.type !== "sqlite" ? `There is no ${current.name || "database"} on this computer yet. It is made, and ${file} set to use it.`
      : `Makes one and writes it in ${file}.`,
    !away && kind !== "other",
  );
  const database = steps[steps.length - 1];
  const fresh = database?.on === true;
  const known = fresh || !!ours || current?.type === "sqlite";
  const elsewhere = `The settings lead to ${current?.name} on ${current?.host}${current ? `:${current.port}` : ""}, which is not a service of Cipi.`;

  if (kind === "laravel" || (kind === "symfony" && (facts.folders.migrations ?? []).some((n) => n.endsWith(".php"))) || kind === "craft") {
    add("tables", "Tables", false, !known ? `${elsewhere} Turn on Database first.` : fresh ? "Runs the migrations, which make the tables of the app." : "Runs the migrations that are missing, if any. What is in the database stays.", fresh, ["packages", "settings", "database"]);
  }
  if (kind === "wordpress") {
    const installed = facts.wordpress?.installed === true && !fresh;
    if (!installed) add("wordpress", "WordPress itself", false, "Its database is empty: this installs it, with an administrator you choose. Turn it off if you are about to bring a copy of the real site.", true, ["packages", "database"]);
    const home = facts.wordpress?.home.replace(/\/$/, "") ?? "";
    if (installed && home && hostOf(home) !== hostOf(facts.urlWhen(true))) {
      add("address", "Address", false, `The database still says ${home}, so links lead there. They are changed to the address here, in every table.`, known, ["https", "database"]);
    }
  }
  if (kind === "laravel") {
    const horizon = requires(facts, "laravel/horizon");
    if (horizon || USES_REDIS.some((k) => s.get(k) === "redis")) {
      const redis = facts.services.find((x) => typeOf(x) === "redis" && x.installed_versions.length > 0);
      const right = redis?.state === "running" && (Number(s.get("REDIS_PORT")) || 6379) === redis.port && HERE.test(s.get("REDIS_HOST") ?? "");
      add("redis", "Redis", right && "It is running, and the app uses it.", `The app keeps its ${horizon ? "jobs" : "cache, sessions or jobs"} in Redis. ${redis ? (redis.state === "running" ? "The .env is set to use the one of Cipi." : "It is started.") : "It is installed and started."}`, true, ["settings"]);
    }
  }
  if (kind !== "other" && kind !== "craft" && (kind !== "symfony" || requires(facts, "symfony/mailer"))) {
    const on = facts.mail?.enabled !== false;
    const set = kind === "wordpress"
      ? facts.files[mailPluginPath(facts)] === mailPlugin(facts.mail?.port ?? MAIL_PORT) && s.get("WP_ENVIRONMENT_TYPE") === "local"
      : Object.entries(mailSettings(facts)).every(([k, v]) => k === "MAIL_USERNAME" || k === "MAIL_PASSWORD" || (v === null ? !s.get(k) : s.get(k) === v));
    add("mail", "Mail", on && set && "What it sends is caught here: you read it in Mail.", `What it sends is caught here, where you read it in Mail, and never reaches anyone.${on ? "" : " The mail catcher is off: it is turned on, and the engine of Cipi starts again."}`, true, ["settings"]);
  }

  const worker = facts.processes.find((p) => WORKER.test(p.command));
  const scheduler = facts.processes.find((p) => SCHEDULER.test(p.command));
  if (kind === "laravel") {
    const connection = queueConnection(facts);
    const wants = has(facts, "app", "Jobs") || (s.get("QUEUE_CONNECTION") ?? "sync") !== "sync" || requires(facts, "laravel/horizon");
    add(
      "queue", "Queue", worker && `${cap(worker.name)} works on the jobs.`,
      `Jobs are ${s.get("QUEUE_CONNECTION") === "sync" || !s.get("QUEUE_CONNECTION") ? "done while the page waits" : `put in ${connection}, and nothing works on them`}. ${requires(facts, "laravel/horizon") ? "Horizon" : "A worker"} does them in the background, and is started again when it stops.`,
      wants, ["packages", "settings", "tables", "redis"],
    );
    add("schedule", "Scheduled tasks", scheduler && `${cap(scheduler.name)} runs them on time.`, hasTasks(facts) ? "The app has tasks with a schedule. This runs them on time, as cron does online." : "No task has a schedule yet. Turn this on if you are about to write one.", hasTasks(facts), ["packages", "settings"]);
    if (requires(facts, "laravel/reverb")) {
      const reverb = facts.services.find((x) => typeOf(x) === "reverb" && x.site === site.name);
      add("realtime", "WebSockets", reverb && "Reverb runs for this site.", "The app uses Reverb. It gets one of its own, and the .env what to call it.", true, ["packages", "settings"]);
    }
    if (has(facts, "storage/app", "public")) add("storage", "Public files", has(facts, "public", "storage") && "The public folder leads to them.", "Uploaded files are not reachable yet: this links them in the public folder.", true, ["packages", "settings"]);
  }
  if (kind === "symfony" && requires(facts, "symfony/messenger")) {
    add("queue", "Messages", worker && `${cap(worker.name)} works on them.`, "A worker takes the messages of the async transport, and is started again when it stops.", !/^(sync|in-memory):/.test(s.get("MESSENGER_TRANSPORT_DSN") ?? "sync:"), ["packages", "database", "tables"]);
  }
  if (kind === "wordpress") {
    const off = s.get("DISABLE_WP_CRON") === "true";
    add("schedule", "Scheduled tasks", scheduler && off && `${cap(scheduler.name)} runs them on time.`, "WordPress runs them only while someone opens a page, which slows the page down. This runs them every minute instead.", true, ["database", "wordpress"]);
    add("login", "Your login", site.wp_auto_login === true && "A click opens wp-admin, already signed in.", "Opens wp-admin already signed in, with a click. It works on this computer only.", true, ["wordpress"]);
    const shown = Object.entries(debugSettings(facts)).every(([k, v]) => s.get(k) === v);
    add(
      "debug", "Errors", shown && "WordPress knows this is your computer, and writes down what goes wrong.",
      bedrock(facts) ? "Tells WordPress that this is your computer, so that it shows what goes wrong." : "Tells WordPress that this is your computer, and writes what goes wrong in wp-content/debug.log instead of on the page.",
      true, ["database"],
    );
  }

  if ("package.json" in facts.files) {
    const tool = packager(facts.folders[""] ?? []);
    const builds = scripts(facts).includes("build");
    const installed = has(facts, "", "node_modules");
    const built = !builds || kind !== "laravel" || has(facts, "public", "build") || has(facts, "public", "hot") || facts.processes.some((p) => /\b(dev|vite|watch)\b/.test(p.command));
    add("frontend", "Styles and scripts", installed && built && "Their packages are there, and they are built.", `${installed ? "" : `${tool} install brings their packages. `}${builds ? "Then build them once, or keep Vite running so that the page follows your changes." : ""}`.trim(), true);
  }
  return steps;
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
