/** Carries out the steps of `plan.ts`, one at a time. What touches the
 *  computer is handed in, so that the order of things can be tested. */
import { parse, put, removeAt } from "@/areas/servers/views/apps/env/text";
import { IpcError } from "@/ipc/client";
import type { SiteProcessSpec } from "@/ipc/types";
import { PROCESS_PRESETS } from "@/lib/siteProcesses";

import { packager } from "../code/runs";
import { newAppKey } from "../env/advice";
import { constants, define, phpText, withSalts } from "../env/wpConfig";
import {
  bedrock, currentDatabase, databaseSettings, debugSettings, engines, isAway, jobsTable, kindOf, mailPlugin, mailPluginPath, mailSettings, queueConnection, requires, scripts, settingsFile, settingsOf, wpFolder,
  type Choices, type Engine, type Facts, type Step, type StepId,
} from "./plan";

export interface Tools {
  /** Runs a program in the folder of the site; returns its exit status. */
  run: (command: string[]) => Promise<number>;
  read: (path: string) => Promise<{ text: string; stamp: string } | null>;
  /** Without a stamp the file must not be there yet. */
  write: (path: string, text: string, stamp: string | null) => Promise<void>;
  startService: (service: string) => Promise<void>;
  /** Returns what the service is called. */
  addService: (type: string, version: string | null, port: number | null, site: string | null) => Promise<string>;
  databases: (service: string) => Promise<string[]>;
  createDatabase: (service: string, name: string) => Promise<void>;
  setSecure: (on: boolean) => Promise<void>;
  addProcess: (spec: SiteProcessSpec) => Promise<void>;
  setAutoLogin: (user: string) => Promise<void>;
  /** Turns the mail catcher on, and waits for it. */
  catchMail: () => Promise<void>;
  /** Puts Composer or WP-CLI on the computer. */
  install: (tool: string) => Promise<void>;
  /** The settings Reverb needs, once it has a port. */
  reverbSettings: (service: string, secure: boolean) => Promise<Record<string, string>>;
  say: (line: string) => void;
}

/** An argument as it would be typed, without the password in it. */
function shown(arg: string): string {
  if (/^--(admin_password|user_pass)=/.test(arg)) return `${arg.slice(0, arg.indexOf("="))}=…`;
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg}'`;
}

const INSTALLS: Record<string, string> = { composer: "composer", wp: "wp-cli" };

export class Setup {
  /** Names of processes added here, next to those the site had. */
  private names: Set<string>;

  constructor(private facts: Facts, private choices: Choices, private tools: Tools, private secure: boolean) {
    this.names = new Set(facts.processes.map((p) => p.name));
  }

  apply(step: StepId): Promise<void> {
    return step === "settings" ? this.app() : this[step]();
  }

  private async run(...command: string[]): Promise<void> {
    this.tools.say(`$ ${command.map(shown).join(" ")}`);
    const program = command[0] ?? "";
    let status: number;
    try {
      status = await this.tools.run(command);
    } catch (e) {
      const tool = INSTALLS[program];
      if (!tool || !(e instanceof IpcError) || e.code !== "missing") throw e;
      await this.tools.install(tool);
      status = await this.tools.run(command);
    }
    if (status !== 0) throw new Error(`${command.slice(0, 3).join(" ")} did not work. What it said is below.`);
  }
  private wp(...args: string[]): Promise<void> {
    const folder = bedrock(this.facts) ? "" : wpFolder(this.facts).replace(/\/$/, "");
    return this.run("wp", ...args, ...(folder ? [`--path=${folder}`] : []));
  }

  /** Changes the settings of the site where they are. */
  private async settings(changes: Record<string, string | null>): Promise<void> {
    const path = settingsFile(this.facts);
    const now = await this.tools.read(path);
    let text = now?.text ?? "";
    if (path.endsWith(".php")) {
      if (!now) {
        const sample = this.facts.files[`${wpFolder(this.facts)}wp-config-sample.php`];
        if (!sample) throw new Error("WordPress itself is not in this folder: there is no wp-config-sample.php to start from.");
        text = withSalts(sample);
      }
      for (const [key, value] of Object.entries(changes)) {
        if (value !== null) text = define(text, key, value === "true" || value === "false" ? value : phpText(value));
      }
    } else {
      if (!now && path === ".env") text = this.facts.files[".env.example"] ?? "";
      for (const [key, value] of Object.entries(changes)) {
        const there = parse(text).entries.findIndex((e) => e.key === key);
        if (value !== null) text = put(text, key, value);
        else if (there >= 0) text = removeAt(text, there);
      }
    }
    if (text === now?.text) return;
    await this.tools.write(path, text, now?.stamp ?? null);
    this.facts.files[path] = text;
    this.tools.say(`${path}: ${Object.keys(changes).join(", ")}`);
    const cached = this.facts.folders["bootstrap/cache"];
    if (cached?.includes("config.php")) {
      // Artisan would go on with the old settings, and so with the old database.
      await this.run("php", "artisan", "config:clear");
      this.facts.folders["bootstrap/cache"] = cached.filter((n) => n !== "config.php");
    }
  }

  /** Nothing here changes a database that is on another computer. */
  private atHome(): void {
    const current = currentDatabase(this.facts);
    if (isAway(current)) throw new Error(`The settings lead to ${current?.name} on ${current?.host}. Nothing is changed there: turn on Database to have one here.`);
  }

  private process(id: string, change: Partial<SiteProcessSpec> = {}): Promise<void> {
    const preset = PROCESS_PRESETS.find((p) => p.id === id)?.spec;
    const spec: SiteProcessSpec = { name: id, command: "", kind: "daemon", stop_signal: "term", ...preset, mode: this.choices.always ? "always" : "on_request", ...change };
    let name = spec.name;
    for (let n = 2; this.names.has(name); n++) name = `${spec.name}-${n}`;
    this.names.add(name);
    return this.tools.addProcess({ ...spec, name });
  }

  private packages = (): Promise<void> => this.run("composer", "install", "--no-interaction", "--no-progress");

  private app = async (): Promise<void> => {
    const text = (await this.tools.read(".env"))?.text ?? this.facts.files[".env.example"] ?? "";
    const has = new Map(parse(text).entries.map((e) => [e.key, e.value]));
    await this.settings({ APP_ENV: "local", ...(has.get("APP_KEY") ? {} : { APP_KEY: newAppKey() }), APP_URL: this.facts.urlWhen(this.secure) });
  };

  private https = async (): Promise<void> => {
    await this.tools.setSecure(true);
    this.secure = true;
    if (kindOf(this.facts.site) === "laravel" && settingsOf(this.facts).has("APP_URL")) await this.settings({ APP_URL: this.facts.urlWhen(true) });
  };

  private ready: { service: string; engine: Engine } | null = null;
  /** Sees that the chosen server runs and has the database; changes no settings. */
  async prepare(): Promise<{ service: string; engine: Engine }> {
    if (this.ready) return this.ready;
    const engine = engines(this.facts).find((e) => e.id === this.choices.engine);
    if (!engine || engine.type === "sqlite") throw new Error("Choose where the database goes.");
    const { database } = this.choices;
    let service = engine.service;
    if (!service) {
      this.tools.say(`${engine.name} ${engine.version ?? ""} is installed. It can take a few minutes.`);
      service = await this.tools.addService(engine.type, engine.version, engine.port, null);
    }
    if (engine.note === "starts it") await this.tools.startService(service);
    if (!(await this.tools.databases(service)).includes(database)) {
      await this.tools.createDatabase(service, database);
      this.tools.say(`${database} is there, on ${engine.name}.`);
    }
    this.ready = { service, engine };
    return this.ready;
  }

  private database = async (): Promise<void> => {
    const { database } = this.choices;
    const chosen = engines(this.facts).find((e) => e.id === this.choices.engine);
    if (chosen?.type === "sqlite") {
      if (!(this.facts.folders.database ?? []).includes("database.sqlite")) await this.tools.write("database/database.sqlite", "", null);
      return this.settings(databaseSettings(this.facts, chosen, database));
    }
    const { engine } = await this.prepare();
    const settings = databaseSettings(this.facts, engine, database);
    if (kindOf(this.facts.site) === "other") {
      for (const [key, value] of Object.entries(settings)) if (value !== null) this.tools.say(`${key}=${value}`);
      return;
    }
    const url = this.facts.urlWhen(this.secure);
    await this.settings({ ...settings, ...(bedrock(this.facts) ? { WP_HOME: url, WP_SITEURL: `${url}/wp` } : {}) });
  };

  private tables = async (): Promise<void> => {
    this.atHome();
    const kind = kindOf(this.facts.site);
    if (kind === "symfony") return this.run("php", "bin/console", "doctrine:migrations:migrate", "--no-interaction", "--allow-no-migration");
    if (kind === "craft") return this.run("php", "craft", "up", "--interactive=0");
    return this.run("php", "artisan", "migrate", "--force", "--no-interaction", ...(this.choices.seed ? ["--seed"] : []));
  };

  private wordpress = async (): Promise<void> => {
    this.atHome();
    const { title, user, password, email } = this.choices;
    await this.wp("core", "install", `--url=${this.facts.urlWhen(this.secure)}`, `--title=${title}`, `--admin_user=${user}`, `--admin_password=${password}`, `--admin_email=${email}`, "--skip-email");
    await this.wp("rewrite", "structure", "/%postname%/");
  };

  private address = async (): Promise<void> => {
    this.atHome();
    const url = this.facts.urlWhen(this.secure);
    const old = (this.facts.wordpress?.home ?? "").replace(/\/$/, "").replace(/^https?:\/\//, "");
    if (!old) throw new Error("The address in the database is not known.");
    for (const scheme of ["https", "http"]) {
      await this.wp("search-replace", `${scheme}://${old}`, url, "--all-tables-with-prefix", "--skip-columns=guid", "--report-changed-only", "--skip-plugins", "--skip-themes");
    }
    const fixed = constants(this.facts.files[settingsFile(this.facts)] ?? "").filter((c) => c.kind === "text" && (c.key === "WP_HOME" || c.key === "WP_SITEURL"));
    if (fixed.length) await this.settings(Object.fromEntries(fixed.map((c) => [c.key, c.value.replace(new RegExp(`^https?://${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), url)])));
  };

  private redis = async (): Promise<void> => {
    const here = this.facts.services.find((s) => (s.type_id ?? s.service) === "redis" && s.installed_versions.length > 0);
    let port = here?.port;
    if (!here) {
      const type = this.facts.addable.find((a) => a.type_id === "redis");
      port = type?.suggested_port ?? 6379;
      this.tools.say("Redis is installed. It can take a minute.");
      await this.tools.addService("redis", engineVersion(type?.available_versions ?? []), port, null);
    } else if (here.state !== "running") await this.tools.startService(here.service);
    await this.settings({ REDIS_HOST: "127.0.0.1", REDIS_PORT: String(port), REDIS_PASSWORD: "null" });
  };

  private mail = async (): Promise<void> => {
    if (this.facts.mail?.enabled === false) await this.tools.catchMail();
    if (kindOf(this.facts.site) !== "wordpress") return this.settings(mailSettings(this.facts));
    const path = mailPluginPath(this.facts);
    const there = await this.tools.read(path);
    const text = mailPlugin(this.facts.mail?.port ?? 2525);
    if (there?.text !== text) await this.tools.write(path, text, there?.stamp ?? null);
    await this.settings({ WP_ENVIRONMENT_TYPE: "local" });
  };

  private queue = async (): Promise<void> => {
    if (kindOf(this.facts.site) === "symfony") return this.process("messages", { command: "php bin/console messenger:consume async --time-limit=3600", stop_grace_secs: 30 });
    const connection = queueConnection(this.facts);
    await this.settings({ QUEUE_CONNECTION: connection });
    if (connection === "database" && !jobsTable(this.facts)) {
      this.atHome();
      await this.run("php", "artisan", "queue:table");
      await this.run("php", "artisan", "migrate", "--force", "--no-interaction");
    }
    await this.process(requires(this.facts, "laravel/horizon") ? "horizon" : "queue");
  };

  private schedule = async (): Promise<void> => {
    if (kindOf(this.facts.site) !== "wordpress") return this.process("schedule");
    const folder = bedrock(this.facts) ? "" : wpFolder(this.facts).replace(/\/$/, "");
    await this.process("cron", { command: `while :; do wp cron event run --due-now${folder ? ` --path=${folder}` : ""}; sleep 60; done` });
    await this.settings({ DISABLE_WP_CRON: "true" });
  };

  private realtime = async (): Promise<void> => {
    const service = await this.tools.addService("reverb", null, null, this.facts.site.name);
    await this.settings({ BROADCAST_CONNECTION: "reverb", ...(await this.tools.reverbSettings(service, this.secure)) });
  };

  private storage = (): Promise<void> => this.run("php", "artisan", "storage:link");

  private frontend = async (): Promise<void> => {
    const names = this.facts.folders[""] ?? [];
    const tool = packager(names);
    if (!names.includes("node_modules")) await this.run(tool, "install");
    const all = scripts(this.facts);
    if (this.choices.frontend === "dev" && all.includes("dev")) return this.process("vite", { command: `${tool} run dev`, ...(kindOf(this.facts.site) === "laravel" ? {} : { readiness: undefined }) });
    if (all.includes("build")) await this.run(tool, "run", "build");
  };

  private login = async (): Promise<void> => {
    const { admin, reset, password } = this.choices;
    if (reset) {
      this.atHome();
      await this.wp("user", "update", admin, `--user_pass=${password}`, "--skip-email");
    }
    await this.tools.setAutoLogin(admin);
  };

  private debug = (): Promise<void> => this.settings(debugSettings(this.facts));
}

const engineVersion = (versions: readonly string[]): string | null => versions[versions.length - 1] ?? null;

export type Outcome = "waits" | "runs" | "done" | "failed" | "skipped";

/** Runs the ticked steps in order. One that fails takes with it only those
 *  that need it. */
export async function applyAll(steps: readonly Step[], setup: Pick<Setup, "apply">, tell: (id: StepId, outcome: Outcome, error?: string) => void, stopped: () => boolean = () => false): Promise<boolean> {
  const lost = new Set<StepId>();
  for (const step of steps) {
    if (stopped() || step.needs?.some((n) => lost.has(n))) {
      lost.add(step.id);
      tell(step.id, "skipped");
      continue;
    }
    tell(step.id, "runs");
    try {
      await setup.apply(step.id);
      tell(step.id, "done");
    } catch (e) {
      lost.add(step.id);
      tell(step.id, "failed", (e as Error).message);
    }
  }
  return lost.size === 0;
}
