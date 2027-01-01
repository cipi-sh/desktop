/** What the settings of a site say here and online. Only names are compared
 *  and shown: a value that differs is how it should be. */
import { parse } from "@/areas/servers/views/apps/env/text";

export interface Differences {
  missingOnline: string[];
  missingHere: string[];
}

/** Belongs to one computer only, or is filled in by the server. */
const LOCAL_ONLY = /^(VITE_|SAIL_|FORWARD_|WWW(USER|GROUP)$|APP_PORT$|APP_SERVICE$|PHP_CLI_SERVER_WORKERS$|TELESCOPE_|DEBUGBAR_|XDEBUG_|NIGHTWATCH_)/;

export function differences(here: string, online: string): Differences {
  const [a, b] = [here, online].map((text) => new Map(parse(text).entries.map((e) => [e.key, e.value])));
  const only = (one: Map<string, string>, other: Map<string, string>): string[] => [...one].filter(([key, value]) => !other.has(key) && value !== "" && value !== "null").map(([key]) => key);
  return { missingOnline: only(a as Map<string, string>, b as Map<string, string>).filter((k) => !LOCAL_ONLY.test(k)), missingHere: only(b as Map<string, string>, a as Map<string, string>) };
}

export interface Found {
  /** As Cipi calls it: mariadb, mysql, pgsql. Null when only the server knows. */
  engine: string | null;
  host: string;
  port: number;
  user: string;
  password: string;
  name: string;
}
const ENGINES: Record<string, string> = { mysql: "mysql", mariadb: "mariadb", pgsql: "pgsql", postgres: "pgsql", postgresql: "pgsql" };
const HERE = /^(localhost|::1|)$/;

/** The database an app uses, from its `.env` on the server. */
export function databaseIn(text: string): Found | null {
  const env = new Map(parse(text).entries.map((e) => [e.key, e.value]));
  const url = env.get("DATABASE_URL") || env.get("DB_URL");
  if (url) {
    const found = /^([a-z0-9]+):\/\/([^:@/]*)(?::([^@]*))?@([^:/?]+)(?::(\d+))?\/([^?]+)/i.exec(url);
    const engine = ENGINES[(found?.[1] ?? "").toLowerCase()];
    if (found && engine) {
      const plain = (t = ""): string => {
        try {
          return decodeURIComponent(t);
        } catch {
          return t;
        }
      };
      return { engine, host: at(found[4]), port: Number(found[5]) || portOf(engine), user: plain(found[2]), password: plain(found[3]), name: plain(found[6]) };
    }
  }
  const craft = env.has("CRAFT_DB_DATABASE") ? "CRAFT_" : "";
  const name = env.get(`${craft}DB_DATABASE`) ?? env.get("DB_NAME") ?? "";
  const user = env.get(`${craft}DB_USERNAME`) ?? env.get(`${craft}DB_USER`) ?? "";
  if (!name || !user) return null;
  const driver = ENGINES[env.get(`${craft}DB_CONNECTION`) ?? env.get("CRAFT_DB_DRIVER") ?? ""] ?? null;
  const [host, port] = (env.get(`${craft}DB_HOST`) ?? env.get("CRAFT_DB_SERVER") ?? "").split(":");
  return { engine: driver, host: at(host), port: Number(env.get(`${craft}DB_PORT`) ?? port) || portOf(driver), user, password: env.get(`${craft}DB_PASSWORD`) ?? "", name };
}
/** A tunnel leads to the address, where `localhost` can also mean a socket. */
const at = (host = ""): string => (HERE.test(host) ? "127.0.0.1" : host);
const portOf = (engine: string | null): number => (engine === "pgsql" ? 5432 : 3306);
