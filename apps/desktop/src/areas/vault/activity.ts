/**
 * Tells the vault that someone is at the keyboard, so it does not lock under
 * their hands, and answers the shortcut that locks it. It never opens the
 * vault: until a page or the palette has, there is nothing to keep open.
 */
import { onScopeDispose } from "vue";

import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { matchChord, type Chord } from "@/lib/shortcuts/chord";
import { isMac } from "@/lib/shortcuts/platform";

import { vaultActive, vaultLock } from "./api";
import { useUnsaved } from "./unsaved";
import { peekVault } from "./useVault";

export const LOCK_CHORD: Chord = { mod: true, alt: true, code: "KeyL" };

/** Often enough for the shortest lock, one minute. */
const EVERY_MS = 20_000;

/** Whether the vault is open and could be locked. */
export function canLock(): boolean {
  const status = peekVault().status.value;
  return status?.state === "open" && status.protection === "password";
}

export async function lockVault(): Promise<void> {
  if (!canLock() || !(await useUnsaved().mayLeave())) return;
  try {
    await vaultLock();
    await peekVault().refresh();
  } catch (e) {
    useToast().error("Couldn't lock the vault", (e as IpcError).message);
  }
}

export function watchActivity(): void {
  let told = 0;
  function active(): void {
    const now = Date.now();
    if (now - told < EVERY_MS || !canLock()) return;
    told = now;
    vaultActive().catch(() => {});
  }
  function onKeydown(event: KeyboardEvent): void {
    if (matchChord(event, LOCK_CHORD, isMac()) && canLock()) {
      event.preventDefault();
      event.stopPropagation();
      void lockVault();
      return;
    }
    active();
  }
  const options = { capture: true, passive: true } as const;
  window.addEventListener("keydown", onKeydown, { capture: true });
  window.addEventListener("pointerdown", active, options);
  window.addEventListener("wheel", active, options);
  onScopeDispose(() => {
    window.removeEventListener("keydown", onKeydown, { capture: true });
    window.removeEventListener("pointerdown", active, options);
    window.removeEventListener("wheel", active, options);
  });
}
