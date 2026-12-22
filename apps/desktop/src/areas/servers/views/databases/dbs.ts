/** `GET /dbs`, and what may be typed about a database. */
export interface Database {
  name: string;
  engine?: string | null;
  user?: string | null;
  /** As the server writes it: `842.17 MB`. */
  size?: string | null;
  size_mb?: number | null;
  app?: string | null;
  /** `own`: made with the app. `linked`: by hand. `namespace`: named after it.
   *  Absent on a server that keeps no links. */
  link?: string | null;
}
export interface Limits {
  max_size: number;
  extensions?: string[];
}

/** One name may be in two engines. */
export const keyOf = (db: Database): string => `${db.engine || "mariadb"}/${db.name}`;

/** Lines a client printed on stderr, which older servers list as databases. */
const isNoise = (name: string): boolean => /^(mysql|mariadb|mysqldump|mariadb-dump|psql):\s*\[?(warning|note|error)\b/i.test(name) || /^(WARNING|NOTICE|DETAIL|HINT|ERROR):\s/.test(name) || name.includes("Using a password on the command line");

export const realOnes = (all: readonly Database[]): Database[] => all.filter((db) => !!db?.name && !isNoise(db.name));

const UNITS: Record<string, number> = { B: 1 / 1024 / 1024, KB: 1 / 1024, MB: 1, GB: 1024, TB: 1024 * 1024 };
export function megabytes(db: Database): number {
  if (typeof db.size_mb === "number") return db.size_mb;
  const [, amount = "0", unit = "MB"] = /^([\d.]+)\s*([KMGT]?B)$/i.exec(db.size ?? "") ?? [];
  return Number(amount) * (UNITS[unit.toUpperCase()] ?? 1);
}

export type By = "name" | "size";
export function pick(all: readonly Database[], { engine, search, by }: { engine: string; search: string; by: By }): Database[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return all
    .filter((db) => engine === "all" || (db.engine || "mariadb") === engine)
    .filter((db) => words.every((word) => `${db.name} ${db.user ?? ""} ${db.app ?? ""}`.toLowerCase().includes(word)))
    .sort((a, b) => (by === "size" ? megabytes(b) - megabytes(a) : 0) || a.name.localeCompare(b.name));
}

export function nameProblem(name: string, taken: readonly string[]): string | null {
  if (name === "") return null;
  if (!/^[a-z][a-z0-9]{2,31}$/.test(name)) return "3 to 32 small letters and digits, the first a letter.";
  return taken.includes(name) ? "There is a database of this name already." : null;
}

export const pathProblem = (path: string): string | null =>
  path === "" || path.endsWith("/") ? null : /^\/[\w./-]+\.sql\.gz$/.test(path) && path.length <= 512 ? null : "The full path of a .sql.gz on the server.";

/** Why a file of this computer cannot be sent, or null. */
export function dumpProblem(dump: { name: string; size: number }, limits: Limits, size: (bytes: number) => string): string | null {
  const kinds = limits.extensions?.length ? limits.extensions : ["sql", "sql.gz"];
  if (!kinds.some((kind) => dump.name.toLowerCase().endsWith(`.${kind}`))) return `Only ${kinds.map((kind) => `.${kind}`).join(" and ")} files can be restored.`;
  if (dump.size === 0) return "This file is empty.";
  return dump.size > limits.max_size ? `This file is ${size(dump.size)}, and the server takes ${size(limits.max_size)} at most. Copy it to the server and give its path.` : null;
}
