import type { DatabaseData, Engine, Environment, TlsMode } from "../api";

/** What the app needs to know about an engine beyond its name on the wire. */
export interface EngineFacts {
  label: string;
  /** Two letters that stand for it where an icon would. */
  mark: string;
  port: number;
  /** The administrator's usual name, for the placeholder. */
  user: string;
}

export const ENGINES: Record<Engine, EngineFacts> = {
  mysql: { label: "MySQL", mark: "My", port: 3306, user: "root" },
  mariadb: { label: "MariaDB", mark: "Ma", port: 3306, user: "root" },
  postgres: { label: "PostgreSQL", mark: "Pg", port: 5432, user: "postgres" },
  sqlite: { label: "SQLite", mark: "Sq", port: 0, user: "" },
  redis: { label: "Redis", mark: "Re", port: 6379, user: "" },
};

export const ENGINE_ORDER: Engine[] = ["mysql", "mariadb", "postgres", "sqlite", "redis"];

export const TLS_OPTIONS: { value: TlsMode; label: string; hint: string }[] = [
  { value: "prefer", label: "If available", hint: "Encrypted when the server offers it. The certificate is not checked." },
  { value: "verify", label: "Always, verified", hint: "Encrypted, and the certificate has to match the host." },
  { value: "off", label: "Off", hint: "Not encrypted. Fine on this computer or through SSH." },
];

export const ENVIRONMENTS: { value: Environment; label: string }[] = [
  { value: "none", label: "Not set" },
  { value: "production", label: "Production" },
  { value: "staging", label: "Staging" },
  { value: "development", label: "Development" },
];

/** The square and the word that mark an environment. */
export const ENVIRONMENT_TONE: Record<Environment, string> = {
  none: "bg-faint/50",
  production: "bg-destructive",
  staging: "bg-warning",
  development: "bg-live",
};

export function environmentLabel(environment: Environment): string {
  return ENVIRONMENTS.find((e) => e.value === environment)?.label ?? "";
}

export function emptyDatabase(engine: Engine = "mysql"): DatabaseData {
  return {
    kind: "database",
    engine,
    host: "",
    port: ENGINES[engine].port,
    username: "",
    password: "",
    database: "",
    path: "",
    tls: "prefer",
    ssh_id: null,
    read_only: false,
    environment: "none",
  };
}

/** The family that can read each other's dumps. */
export function family(engine: Engine): string {
  return engine === "mariadb" ? "mysql" : engine;
}

/** The connection id of a database service of this computer. With a site it is
 *  one of its own: its tabs and its transactions are not those of the others. */
export function localId(engine: Engine, port: number, site?: string): string {
  return `local:${engine}:${port}${site ? `:${site}` : ""}`;
}
/** The connection id of an SQLite file of this computer, by its full path. */
export function fileId(path: string): string {
  return `local:sqlite:${path}`;
}

export interface LocalId {
  engine: Engine;
  port: number;
  /** The site it is for, when it is for one. */
  site?: string;
  /** The file, with SQLite. */
  path?: string;
}

/** What an id of this computer is about: null for one of the vault. */
export function parseLocalId(id: string): LocalId | null {
  const found = /^local:([a-z]+):(.+)$/s.exec(id);
  const [, engine = "", rest = ""] = found ?? [];
  if (!(engine in ENGINES)) return null;
  if (engine === "sqlite") return { engine, port: 0, path: rest };
  const at = /^(\d+)(?::(.+))?$/.exec(rest);
  return at ? { engine: engine as Engine, port: Number(at[1]), ...(at[2] ? { site: at[2] } : {}) } : null;
}

/** `user@host:port/database` without what is empty or usual. */
export function describeConnection(data: DatabaseData): string {
  if (data.engine === "sqlite") return data.path;
  const user = data.username ? `${data.username}@` : "";
  const port = data.port && data.port !== ENGINES[data.engine].port ? `:${data.port}` : "";
  return `${user}${data.host}${port}${data.database ? `/${data.database}` : ""}`;
}
