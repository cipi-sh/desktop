import type { SshSource } from "./api";
import { useSessions, type SessionView } from "./sessions";

/** Where a tab is. */
export const sessionPath = (key: string): string => `/vault/ssh/session/${key}`;

export interface OpenSsh {
  /** A vault item of kind `ssh`. */
  itemId: string;
  view?: SessionView;
  /** A new tab, even if the server already has one. */
  another?: boolean;
}

/** Opens a saved connection in a tab, or goes to the one it has. */
export function openSsh({ itemId, view = "terminal", another = false }: OpenSsh): Promise<void> {
  const sessions = useSessions();
  const open = another ? undefined : sessions.ofItem(itemId);
  if (open) {
    sessions.show(open, view);
    if (open.state === "closed") void sessions.connect(open);
    return go(open.key);
  }
  return start({ kind: "item", id: itemId }, view);
}

export interface OpenAdHoc {
  host: string;
  port?: number;
  /** Empty is who the user is on this computer. */
  username?: string;
  view?: SessionView;
}

/** Opens a server that is not in the vault, with the agent, the keys in
 *  `~/.ssh`, or a password it asks for. */
export function openSshAdHoc({ host, port = 22, username = "", view = "terminal" }: OpenAdHoc): Promise<void> {
  return start({ kind: "adhoc", host, port, username }, view);
}

function start(source: SshSource, view: SessionView): Promise<void> {
  return go(useSessions().open(source, view).key);
}

/** The router imports every area, this one too: it is asked for when needed. */
async function go(key: string): Promise<void> {
  const { router } = await import("@/router");
  await router.push(sessionPath(key));
}
