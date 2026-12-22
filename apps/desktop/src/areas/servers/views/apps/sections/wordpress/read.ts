export interface Item {
  name: string;
  status: string;
  version: string;
  /** "available" when a newer one is out. */
  update?: string;
  update_version?: string;
}
export interface Wordpress {
  version?: string;
  core_update?: { version: string; type?: string } | null;
  updates?: number;
  plugins?: Item[];
  themes?: Item[];
  snapshots?: number;
  managed?: string;
  can_update?: boolean;
  site_url?: string;
}
export interface Snapshot {
  id: string;
  at: string;
  what: string;
  version: string;
  db_bytes: number;
  files_bytes: number;
  paths?: string[];
}
export type Kind = "plugins" | "themes";

export const waits = (item: Item): boolean => item.update === "available";
/** What waits for an update first, then what is in use, then by name. */
export const inOrder = (items: readonly Item[]): Item[] =>
  [...items].sort((a, b) => Number(waits(b)) - Number(waits(a)) || Number(b.status !== "inactive") - Number(a.status !== "inactive") || a.name.localeCompare(b.name));

/** The server says in words why there is nothing to show; both have their own page. */
export const isNotWordpress = (message: string): boolean => /does not run WordPress/i.test(message);
export const lacksWpCli = (message: string): boolean => /WP-CLI is not installed/i.test(message);

export const whatWord = (what: string): string => ({ all: "everything", core: "the core", plugins: "plugins", themes: "themes" })[what] ?? what;
