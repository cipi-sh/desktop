/**
 * Reads a connection from what people have at hand: a URL, or the `.env` of a
 * Laravel project. Only what the text says is returned, so it can be laid over
 * a form that is already half filled.
 */
import type { DatabaseData, Engine, Environment, TlsMode } from "../api";
import { ENGINES } from "./engines";

export interface ReadConnection {
  data: Partial<Omit<DatabaseData, "kind">> & { engine: Engine };
  /** A name for it, if the text has one. */
  name: string | null;
  /** What was read but could not be kept, for the user to know. */
  notes: string[];
}

const SCHEMES: Record<string, Engine> = {
  mysql: "mysql",
  mysql2: "mysql",
  mariadb: "mariadb",
  postgres: "postgres",
  postgresql: "postgres",
  pgsql: "postgres",
  sqlite: "sqlite",
  sqlite3: "sqlite",
  redis: "redis",
  rediss: "redis",
  valkey: "redis",
  valkeys: "redis",
};

const ENVIRONMENT_WORDS: Record<string, Environment> = {
  production: "production",
  prod: "production",
  live: "production",
  staging: "staging",
  stage: "staging",
  local: "development",
  dev: "development",
  development: "development",
  testing: "development",
};

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const tlsWord = (params: URLSearchParams): string =>
  (params.get("sslmode") ?? params.get("ssl-mode") ?? params.get("tls") ?? params.get("ssl") ?? "").toLowerCase();

function tlsOf(params: URLSearchParams): TlsMode | null {
  const word = tlsWord(params);
  if (["disable", "disabled", "off", "false", "0"].includes(word)) return "off";
  if (["verify-full", "verify-ca", "verify_identity", "verify_ca", "verify", "strict"].includes(word)) return "verify";
  return word ? "prefer" : null;
}

/** Encryption that is required but not verified has no equal here, and what is
 *  taken in its place would also connect without. */
const tlsNote = (params: URLSearchParams): string[] =>
  ["require", "required", "true", "1"].includes(tlsWord(params))
    ? ['It requires encryption. "If available" would also connect without it: choose "Always, verified" if the server has a valid certificate.']
    : [];

/** Reads `scheme://user:password@host:port/database?options`. The last `@`
 *  ends the password, so one that was never encoded still works. */
function fromUrl(text: string): ReadConnection | null {
  const match = /^([a-z][a-z0-9+]*):(?:\/\/)?(.*)$/is.exec(text);
  if (!match) return null;
  const [scheme, ...via] = match[1]!.toLowerCase().split("+");
  const engine = SCHEMES[scheme!];
  if (!engine) return null;
  const notes = tlsNote(new URLSearchParams(splitOnce(match[2]!, "?")[1]));
  if (via.includes("ssh")) notes.push("The link goes through SSH: choose the SSH connection below.");
  const [rest, query = ""] = splitOnce(match[2]!, "?");
  const params = new URLSearchParams(query);
  const data: ReadConnection["data"] = { engine };
  const tls = tlsOf(params);
  if (tls) data.tls = tls;
  else if (scheme === "rediss" || scheme === "valkeys") data.tls = "verify";
  const environment = ENVIRONMENT_WORDS[(params.get("env") ?? "").toLowerCase()];
  if (environment) data.environment = environment;
  const name = params.get("name");

  if (engine === "sqlite") {
    data.path = decode(rest);
    return data.path ? { data, name, notes } : null;
  }

  const slash = via.includes("ssh") && /^[^/]*\/[^/]*@/.test(rest) ? rest.indexOf("/") : findPath(rest);
  let authority = slash < 0 ? rest : rest.slice(0, slash);
  const database = slash < 0 ? "" : decode(rest.slice(slash + 1)).replace(/\/+$/, "");
  if (via.includes("ssh") && slash >= 0 && database.includes("/")) {
    return fromTunnel(scheme!, rest.slice(slash + 1), query, notes);
  }
  const at = authority.lastIndexOf("@");
  if (at >= 0) {
    const [user, password = ""] = splitOnce(authority.slice(0, at), ":");
    data.username = decode(user);
    data.password = decode(password);
    authority = authority.slice(at + 1);
  }
  const host = /^(\[[^\]]+\]|[^:]*)(?::(\d+))?$/.exec(authority);
  if (!host) return null;
  data.host = decode(host[1]!.replace(/^\[|\]$/g, "")) || params.get("host") || "127.0.0.1";
  data.port = host[2] ? Number(host[2]) : ENGINES[engine].port;
  data.database = database || params.get("dbname") || (engine === "redis" ? "0" : "");
  return { data, name, notes };
}

/** Reads the inner half of `mysql+ssh://user@bastion/user:password@host/database`,
 *  as TablePlus writes a connection through SSH. */
function fromTunnel(scheme: string, inner: string, query: string, notes: string[]): ReadConnection | null {
  const read = fromUrl(`${scheme}://${inner}${query ? `?${query}` : ""}`);
  return read && { ...read, notes: [...notes, ...read.notes] };
}

function splitOnce(text: string, by: string): [string, string?] {
  const at = text.indexOf(by);
  return at < 0 ? [text] : [text.slice(0, at), text.slice(at + by.length)];
}

/** The `/` that starts the database: the first after the host, which comes
 *  after the last `@`. */
function findPath(rest: string): number {
  const at = rest.lastIndexOf("@");
  return rest.indexOf("/", at + 1);
}

/** The variables of a `.env` text, quotes and comments resolved. */
export function readEnv(text: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/i.exec(line);
    if (!match) continue;
    const [, name, raw] = match;
    const quoted = /^(["'])(.*?)\1(?:\s*#.*)?$/.exec(raw!);
    let value = quoted ? quoted[2]! : raw!.replace(/\s+#.*$/, "").replace(/^#.*$/, "");
    if (quoted?.[1] === '"') value = value.replace(/\\(["\\$])/g, "$1");
    if (!quoted && value.toLowerCase() === "null") value = "";
    vars.set(name!.toUpperCase(), value);
  }
  for (const [name, value] of vars) {
    vars.set(name, value.replace(/\$\{([A-Z0-9_]+)\}/gi, (_, other: string) => vars.get(other.toUpperCase()) ?? ""));
  }
  return vars;
}

/** The databases of a Laravel `.env`: the SQL one, then Redis. */
function fromEnv(text: string): ReadConnection[] {
  const vars = readEnv(text);
  const found: ReadConnection[] = [];
  const environment = ENVIRONMENT_WORDS[(vars.get("APP_ENV") ?? "").toLowerCase()];
  const app = vars.get("APP_NAME") || null;
  const label = (read: ReadConnection): ReadConnection => ({
    ...read,
    name: read.name ?? app,
    data: { ...(environment && environment !== "development" ? { environment } : {}), ...read.data },
  });

  const url = vars.get("DB_URL") || vars.get("DATABASE_URL");
  const fromLink = url ? fromUrl(url) : null;
  const connection = (vars.get("DB_CONNECTION") ?? "").toLowerCase();
  if (fromLink) {
    found.push(label(fromLink));
  } else if (connection || vars.has("DB_HOST") || vars.has("DB_DATABASE")) {
    const port = Number(vars.get("DB_PORT"));
    const engine = SCHEMES[connection] ?? (port === 5432 ? "postgres" : "mysql");
    if (engine === "sqlite") {
      const path = vars.get("DB_DATABASE") ?? "";
      found.push(
        label({
          data: { engine, path },
          name: null,
          notes: path.startsWith("/") || path.startsWith("~") ? [] : ["Choose the file: the .env does not give its full path."],
        }),
      );
    } else {
      const data: ReadConnection["data"] = {
        engine,
        host: vars.get("DB_HOST") || "127.0.0.1",
        port: port || ENGINES[engine].port,
        username: vars.get("DB_USERNAME") ?? "",
        password: vars.get("DB_PASSWORD") ?? "",
        database: vars.get("DB_DATABASE") ?? "",
      };
      const mode = new URLSearchParams({ sslmode: vars.get("DB_SSLMODE") ?? "" });
      const tls = tlsOf(mode);
      if (tls) data.tls = tls;
      found.push(label({ data, name: null, notes: tlsNote(mode) }));
    }
  }

  const redisUrl = vars.get("REDIS_URL");
  const redisLink = redisUrl ? fromUrl(redisUrl) : null;
  if (redisLink) {
    found.push(label(redisLink));
  } else if (vars.has("REDIS_HOST")) {
    const [scheme, host] = /^(tls|rediss):\/\/(.*)$/i.exec(vars.get("REDIS_HOST")!)?.slice(1) ?? ["", vars.get("REDIS_HOST")!];
    const encrypted = !!scheme || vars.get("REDIS_SCHEME")?.toLowerCase() === "tls";
    found.push(
      label({
        data: {
          engine: "redis",
          host: host || "127.0.0.1",
          port: Number(vars.get("REDIS_PORT")) || ENGINES.redis.port,
          username: vars.get("REDIS_USERNAME") ?? "",
          password: vars.get("REDIS_PASSWORD") ?? "",
          database: vars.get("REDIS_DB") || "0",
          ...(encrypted ? { tls: "verify" as const } : {}),
        },
        name: null,
        notes: [],
      }),
    );
  }
  return found;
}

/** Reads every connection in a text. None means it is neither a URL nor a
 *  `.env` with a database in it. */
export function readConnections(text: string): ReadConnection[] {
  const trimmed = text.trim().replace(/^["'`]|["'`]$/g, "");
  if (!/\n/.test(trimmed)) {
    const url = fromUrl(trimmed);
    if (url) return [url];
  }
  return fromEnv(text);
}
