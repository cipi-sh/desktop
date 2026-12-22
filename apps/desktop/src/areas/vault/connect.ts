/** Opens a saved connection, from wherever its item is shown. */
import type { Router } from "vue-router";

import type { ItemKind } from "./api";
import { openSsh } from "./ssh/open";

export const canConnect = (kind: ItemKind): boolean => kind === "ssh" || kind === "database";

/** A server opens in a tab of its own, a database on its page. */
export function connectTo(item: { id: string; kind: ItemKind }, router: Pick<Router, "push">): void {
  if (item.kind === "ssh") void openSsh({ itemId: item.id });
  else if (item.kind === "database") void router.push(`/vault/databases/${item.id}`);
}
