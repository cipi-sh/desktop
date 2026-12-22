/** Ways into a database for the rest of the app. */
import type { Engine } from "../api";
import { localId } from "./engines";
import { chooseDatabase, OVERVIEW, workspace } from "./workspace";

export const workspacePath = (id: string): string => `/vault/databases/${encodeURIComponent(id)}`;

/** Opens the workspace of a vault item of kind `database`. */
export function openDatabase({ itemId, database }: { itemId: string; database?: string }): Promise<void> {
  return go(itemId, database);
}

/** Opens a database service of this computer, which needs no vault item: the
 *  address is this computer and the user the one the service was set up with. */
export function openLocalDatabase({ engine, port, database }: { engine: Engine; port: number; database?: string }): Promise<void> {
  return go(localId(engine, port), database);
}

async function go(id: string, database?: string): Promise<void> {
  if (database) {
    const ws = workspace(id);
    ws.active = OVERVIEW;
    if (ws.state === "open") void chooseDatabase(ws, database);
    else ws.database = database;
  }
  // The router imports every area, this one too: it is asked for when needed.
  const { router } = await import("@/router");
  await router.push(workspacePath(id));
}
