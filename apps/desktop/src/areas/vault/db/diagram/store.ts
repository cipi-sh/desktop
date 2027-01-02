/** The drawings of this session, by connection and database: what was read, how
 *  it is shown and where the user was looking. How it is shown is kept. */
import { markRaw, reactive, watch } from "vue";

import type { IpcError } from "@/ipc/client";

import { dbDiagram, type Diagram } from "../api";
import { parseLocalId } from "../engines";
import type { Workspace } from "../workspace";
import { usual, type Options } from "./model";

export interface Look {
  x: number;
  y: number;
  k: number;
}
export interface Drawing {
  options: Options;
  /** Null until it is fitted to the window. */
  look: Look | null;
  selected: string;
}
interface Read {
  diagram: Diagram | null;
  error: string;
  loading: boolean;
}

const reads = reactive(new Map<string, Read>());
const drawings = reactive(new Map<string, Drawing>());
const key = (ws: Workspace, database: string): string => `${ws.id}|${database}`;
/** The same database is drawn the same from the page of a site. */
const storage = (ws: Workspace, database: string): string => {
  const local = parseLocalId(ws.id);
  return `cipi.db.diagram.${local && !local.path ? `local:${local.engine}:${local.port}` : ws.id}|${database}`;
};

export function readOf(ws: Workspace, database: string): Read {
  const id = key(ws, database);
  if (!reads.has(id)) reads.set(id, { diagram: null, error: "", loading: false });
  return reads.get(id)!;
}

export async function load(ws: Workspace, database: string): Promise<void> {
  const mine = readOf(ws, database);
  if (mine.loading) return;
  mine.loading = true;
  mine.error = "";
  try {
    mine.diagram = markRaw(await dbDiagram(ws.id, database));
  } catch (e) {
    mine.error = (e as IpcError).message;
  } finally {
    mine.loading = false;
  }
}

/** The structure changed: what was read is read again when it is looked at. */
export function forget(ws: Workspace): void {
  for (const [id, read] of reads) if (id.startsWith(`${ws.id}|`)) read.diagram = null;
}

/** The drawing of a database, or of one table with those around it. */
export function drawingOf(ws: Workspace, database: string, table = ""): Drawing {
  const id = `${key(ws, database)}|${table}`;
  const known = drawings.get(id);
  if (known) return known;
  const options = usual();
  if (table) Object.assign(options, { around: [table] });
  else {
    try {
      const kept = JSON.parse(localStorage.getItem(storage(ws, database)) ?? "{}") as Partial<Options>;
      for (const name of Object.keys(options) as (keyof Options)[]) if (typeof kept[name] === typeof options[name]) Object.assign(options, { [name]: kept[name] });
    } catch {
      // As it is the first time.
    }
  }
  drawings.set(id, { options, look: null, selected: table });
  const mine = drawings.get(id)!;
  if (!table) {
    watch(
      () => mine.options,
      (now) => {
        try {
          localStorage.setItem(storage(ws, database), JSON.stringify(now));
        } catch {
          // Full: it stays until the app closes.
        }
      },
      { deep: true },
    );
  }
  return mine;
}
export function resetDiagrams(): void {
  reads.clear();
  drawings.clear();
}
