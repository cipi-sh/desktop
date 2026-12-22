import { reactive } from "vue";

/** Where the last dump of each database went, as far as this computer knows:
 *  the server does not list them. */
export interface Backup {
  file: string;
  at: string;
}
const KEY = "cipi.servers.dbs.backups";
const kept = reactive<Record<string, Backup>>(read());

function read(): Record<string, Backup> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Backup>;
  } catch {
    return {};
  }
}

export const lastBackup = (server: string, db: string): Backup | null => kept[`${server}/${db}`] ?? null;

export function rememberBackup(server: string, db: string, file: string): void {
  kept[`${server}/${db}`] = { file, at: new Date().toISOString() };
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    return;
  }
}
