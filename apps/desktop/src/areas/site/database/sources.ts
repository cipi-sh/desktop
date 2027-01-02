/** What a site keeps its data in, read from its settings, and what else can be
 *  opened from its page. */
import { parse } from "@/areas/servers/views/apps/env/text";
import type { Engine, ItemSummary } from "@/areas/vault/api";
import { ENGINES, fileId, localId } from "@/areas/vault/db/engines";
import { listServices } from "@/ipc/client";
import type { ServiceStatus, SiteEntry } from "@/ipc/types";

import { CONTAINER, currentDatabase, DRIVER, fromUrl, HERE, serviceOf, typeOf, wpFolder, type Current, type Facts } from "../setup/plan";
import { textOf } from "../setup/useSetup";

export interface Source {
  /** The connection. */
  id: string;
  engine: Engine;
  label: string;
  detail: string;
  group: "site" | "here" | "saved";
  /** The database to begin with. */
  database?: string;
  /** What runs it, when Cipi does. */
  service?: ServiceStatus;
}

/** CodeIgniter and others. */
const OTHER_NAMES: Record<string, string> = { mysqli: "mysql", postgre: "postgres", sqlite3: "sqlite" };

export interface Settings {
  named: Current | null;
  /** Its Redis, when it names one. */
  redis: { host: string; port: number } | null;
}

/** CodeIgniter writes its names with dots, which are not of a .env. */
const undotted = (text: string): string => text.replace(/^[ \t]*[a-z]+(?:\.\w+)+(?=[ \t]*=)/gim, (key) => key.trim().replace(/\./g, "_"));

/** The settings of the frameworks the wizard knows, and the usual names of the
 *  others. */
export function readSettings(site: SiteEntry, files: Record<string, string>): Settings {
  const env = new Map(["config/.env", ".env", ".env.local"].flatMap((f) => parse(undotted(files[f] ?? "")).entries.map((e) => [e.key, e.value] as const)));
  const get = (...keys: string[]): string => keys.map((k) => env.get(k)).find(Boolean) ?? "";
  let named = currentDatabase({ site, files, services: [], folders: {} } as unknown as Facts);
  if (!named) {
    const driver = get("DB_CONNECTION", "DB_DRIVER", "database_default_DBDriver").toLowerCase().replace("pdo_", "");
    const type = DRIVER[driver] ?? OTHER_NAMES[driver];
    const name = get("DB_DATABASE", "DB_NAME", "database_default_database");
    named = fromUrl(get("DATABASE_URL", "DB_URL"));
    if (!named && name) {
      const kind = type ?? (get("DB_PORT", "database_default_port") === "5432" ? "postgres" : "mysql");
      named = { type: kind, host: kind === "sqlite" ? "" : get("DB_HOST", "database_default_hostname") || "127.0.0.1", port: Number(get("DB_PORT", "database_default_port")) || (kind === "postgres" ? 5432 : 3306), name };
    }
  }
  const url = /^rediss?:\/\/(?:[^@/]*@)?([^:/?]*)(?::(\d+))?/i.exec(get("REDIS_URL"));
  const host = url?.[1] ?? get("REDIS_HOST");
  return { named, redis: host ? { host, port: Number(url?.[2] ?? get("REDIS_PORT")) || 6379 } : null };
}

/** Where an SQLite file is: the settings may say it from the project, in the
 *  words of the framework, or not at all. */
export function fileOf(site: SiteEntry, name: string): string {
  const root = site.document_root.replace(/\/+$/, "");
  if (!name) return `${root}/database/database.sqlite`;
  const told = name.replace("%kernel.project_dir%", root).replace("%kernel.environment%", "dev");
  return told.startsWith("/") ? told : `${root}/${told}`;
}

/** The connections of the vault that lead where the settings do. */
function savedFor(items: readonly ItemSummary[], named: Current): ItemSummary[] {
  const there = items.filter((i) => i.kind === "database" && i.detail.replace(/^.*@/, "").split(/[:/]/)[0] === named.host);
  return [...there].sort((a, b) => Number(b.name.includes(named.name)) - Number(a.name.includes(named.name)));
}

/** Everything that can be opened: what the site uses first. */
export function sourcesOf(site: SiteEntry, settings: Settings, services: readonly ServiceStatus[], items: readonly ItemSummary[]): Source[] {
  const { named, redis } = settings;
  const out: Source[] = [];
  const add = (s: Source): void => void (out.some((o) => o.id === s.id) || out.push(s));
  const here = services.filter((s) => typeOf(s) in ENGINES && s.selected_version);
  const local = (s: ServiceStatus, group: Source["group"], database?: string): Source => ({
    id: localId(typeOf(s) as Engine, s.port, site.name),
    engine: typeOf(s) as Engine,
    label: database || s.display_name,
    detail: database ? s.display_name : `port ${s.port}`,
    group,
    database,
    service: s,
  });
  if (named?.type === "sqlite") {
    const path = fileOf(site, named.name);
    add({ id: fileId(path), engine: "sqlite", label: path.split("/").pop() ?? path, detail: "SQLite, in the project", group: "site" });
  } else if (named) {
    const service = serviceOf({ services: here } as unknown as Facts, named);
    if (service) add(local(service, "site", named.name));
    else for (const i of savedFor(items, named)) add({ id: i.id, engine: i.engine ?? "mysql", label: i.name, detail: i.detail, group: "site", database: named.name });
  }
  const its = redis && here.find((s) => typeOf(s) === "redis" && s.port === redis.port && HERE.test(redis.host));
  if (its) add(local(its, "site"));
  for (const s of here) add(local(s, "here"));
  for (const i of items) if (i.kind === "database") add({ id: i.id, engine: i.engine ?? "mysql", label: i.name, detail: i.detail, group: "saved" });
  return out;
}

/** Why none of them is the site's own. Empty when one is. */
export function whyNone(settings: Settings, sources: readonly Source[]): string {
  const { named } = settings;
  if (sources.some((s) => s.group === "site" && s.engine !== "redis")) return "";
  if (!named) return "Its settings do not name a database.";
  const type = ENGINES[named.type as Engine]?.label ?? named.type;
  if (CONTAINER.test(named.host)) return `Its settings name ${named.name} on “${named.host}”, which only its containers can reach.`;
  if (HERE.test(named.host)) return `Its settings name ${named.name || "a database"} on ${type}, port ${named.port}, and Cipi has no such service.`;
  return `Its settings name ${named.name} on ${named.host}. Save a connection to it, also through SSH, and it opens here.`;
}

export async function look(site: SiteEntry): Promise<{ settings: Settings; services: ServiceStatus[] }> {
  const at = wpFolder({ site } as Facts);
  const paths = [...new Set([".env", ".env.local", "config/.env", "config/application.php", "wp-config.php", `${at}wp-config.php`])];
  const [services, ...texts] = await Promise.all([listServices(), ...paths.map((path) => textOf(site.name, path))]);
  const files = Object.fromEntries(paths.map((path, i) => [path, texts[i]]).filter((f): f is [string, string] => typeof f[1] === "string"));
  return { settings: readSettings(site, files), services };
}
