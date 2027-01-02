/** The databases of the sites visited last stay connected, with their results;
 *  the others let go of the server, which has room for so many. */
import { disconnect, isDirty, type Workspace } from "@/areas/vault/db/workspace";
import { parseLocalId } from "@/areas/vault/db/engines";

const MOST = 4;
let last: Workspace[] = [];

const busy = (ws: Workspace): boolean =>
  ws.tabs.some((t) => isDirty(t) || (t.kind === "query" && (t.running !== null || t.transaction !== "none")));

export function lingering(ws: Workspace): void {
  // Those of Databases are closed there, by who opened them.
  const own = parseLocalId(ws.id);
  if (!own?.site && !own?.path) return;
  last = [ws, ...last.filter((w) => w.id !== ws.id && w.state !== "idle")];
  const over = last.slice(MOST).filter((w) => w.state === "open" && !busy(w));
  last = last.filter((w) => !over.includes(w));
  for (const w of over) void disconnect(w);
}
