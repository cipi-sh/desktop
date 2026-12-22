/** The saved queries of each connection, read once and after each change. */
import { reactive } from "vue";

import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { useVault } from "../useVault";
import { dbDeleteQuery, dbQueries, dbSaveQuery, type SavedQuery } from "./api";
import { ask } from "./ask";
import { parseLocalId } from "./engines";
import type { QueryTab, Workspace } from "./workspace";

const known = reactive(new Map<string, SavedQuery[]>());

export const queriesOf = (connection: string): SavedQuery[] => known.get(connection) ?? [];

export async function loadQueries(connection: string): Promise<void> {
  try {
    known.set(connection, await dbQueries(connection));
  } catch {
    // Without the vault there are none; the workspace works without them.
    known.set(connection, []);
  }
}

/** Whether queries can be kept at all: they are in the vault. */
export const canSaveQueries = (): boolean => useVault().open.value;

/** Saves the text of a tab, as its query or as a new one. */
export async function saveQuery(ws: Workspace, tab: QueryTab, name: string, everywhere: boolean): Promise<boolean> {
  const local = parseLocalId(ws.id) !== null;
  const before = queriesOf(ws.id).find((q) => q.id === tab.saved?.id);
  const text = tab.text;
  try {
    const id = await dbSaveQuery({
      id: before?.id ?? "",
      connection_id: everywhere || local ? null : ws.id,
      name,
      text,
      updated_at: 0,
    });
    tab.saved = { id, text };
    tab.title = name;
    await loadQueries(ws.id);
    return true;
  } catch (e) {
    useToast().error("Couldn't save the query", (e as IpcError).message);
    return false;
  }
}

export async function deleteQuery(ws: Workspace, query: SavedQuery): Promise<void> {
  const yes = await ask({
    title: `Delete the query ${query.name}?`,
    body: query.connection_id === null ? "It is saved for every connection, and goes from all of them." : "A tab that shows it keeps its text.",
    confirmLabel: "Delete the query",
    tone: "danger",
  });
  if (!yes) return;
  try {
    await dbDeleteQuery(query.id);
    for (const tab of ws.tabs) if (tab.kind === "query" && tab.saved?.id === query.id) tab.saved = null;
    await loadQueries(ws.id);
  } catch (e) {
    useToast().error("Couldn't delete the query", (e as IpcError).message);
  }
}
