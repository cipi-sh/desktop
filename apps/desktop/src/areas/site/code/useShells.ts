import { markRaw, reactive } from "vue";

import type { Pane, Wire } from "@/areas/vault/ssh/terminal";

import { ackShell, closeShell, openShell, resizeShell, writeShell, type ShellAsk } from "../api";

export interface LocalShell {
  readonly id: string;
  /** What it was opened for, or nothing for a plain terminal. */
  readonly title: string;
  readonly pane: Pane;
  readonly ask: ShellAsk;
}

/** The terminal of the app, on a shell of this computer. */
export function localWire(ask: ShellAsk): Wire {
  return {
    open: (_, size, __, onOutput, onEnd) => openShell(ask, size, onOutput, onEnd),
    write: writeShell,
    resize: resizeShell,
    ack: ackShell,
    close: closeShell,
  };
}

/** Starts a terminal. `ended` hears its exit code. */
export async function startPane(ask: ShellAsk, ended: (status: number | null) => void = () => {}): Promise<Pane> {
  const { createPane } = await import("@/areas/vault/ssh/terminal");
  const pane: Pane = markRaw(
    createPane({
      wire: localWire(ask),
      mayPaste: () => true,
      focused: () => {},
      ended: (end) => ended(end.event === "exit" ? end.status : null),
      again: () => void pane.open(""),
      split: () => {},
    }),
  );
  void pane.open("");
  return pane;
}

export interface Shells {
  list: LocalShell[];
  active: string | null;
}
const all = new Map<string, Shells>();

/** The terminals of a site. They go on while the user is elsewhere. */
export function useShells(site: string) {
  let shells = all.get(site);
  if (!shells) all.set(site, (shells = reactive<Shells>({ list: [], active: null }) as Shells));
  const mine = shells;

  async function open(ask: Omit<ShellAsk, "site"> & { title?: string } = {}): Promise<LocalShell> {
    const { title = "", ...rest } = ask;
    const full: ShellAsk = { ...rest, site };
    const pane = await startPane(full, (status) => {
      // A plain terminal the user left goes away, a command stays to be read.
      if (status === 0 && !full.run) close(shell.id);
    });
    const shell: LocalShell = { id: pane.id, title, pane, ask: full };
    mine.list.push(shell);
    mine.active = shell.id;
    return shell;
  }
  function close(id: string): void {
    const at = mine.list.findIndex((s) => s.id === id);
    if (at < 0) return;
    mine.list[at]?.pane.dispose();
    mine.list.splice(at, 1);
    if (mine.active === id) mine.active = (mine.list[at] ?? mine.list[at - 1])?.id ?? null;
  }
  return { shells: mine, open, close };
}
export type ShellStore = ReturnType<typeof useShells>;
