/**
 * The statements run on each connection, kept on this computer. What sets a
 * password is never written down, as the engines' own shells do.
 */
export interface Past {
  sql: string;
  database: string;
  /** Unix seconds. */
  at: number;
  took_ms: number;
  /** Rows returned or changed; null when it failed. */
  rows: number | null;
}

const KEEP = 200;
const LONGEST = 10_000;
const SECRET = /identified\s+(by|with|via)|password|create\s+(user|role)|alter\s+(user|role)|^\s*auth\b|requirepass|masterauth/i;

const keyOf = (connection: string): string => `cipi.db.history.${connection}`;

export function readHistory(connection: string): Past[] {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(keyOf(connection)) ?? "[]");
    return Array.isArray(found) ? (found as Past[]) : [];
  } catch {
    return [];
  }
}

/** Adds statements, newest first. The same one run again moves to the top. */
export function remember(connection: string, statements: Past[]): Past[] {
  const kept = statements.filter((p) => p.sql.length <= LONGEST && !SECRET.test(p.sql));
  const before = readHistory(connection);
  const all = [...kept.reverse(), ...before];
  const seen = new Set<string>();
  const next = all.filter((p) => {
    const key = `${p.database}\n${p.sql}`;
    return !seen.has(key) && seen.add(key);
  });
  return write(connection, next.slice(0, KEEP));
}

export function clearHistory(connection: string): Past[] {
  localStorage.removeItem(keyOf(connection));
  return [];
}

function write(connection: string, history: Past[]): Past[] {
  try {
    localStorage.setItem(keyOf(connection), JSON.stringify(history));
  } catch {
    localStorage.removeItem(keyOf(connection));
  }
  return history;
}
