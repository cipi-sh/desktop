/** What was kept in the browser's storage under `key`; null when there is
 *  nothing, or when what is there cannot be read. */
export function recall<T>(storage: Storage, key: string): T | null {
  try {
    return JSON.parse(storage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
