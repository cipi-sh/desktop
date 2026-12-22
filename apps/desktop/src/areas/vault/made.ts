/**
 * The passwords copied from the generator since the app started: whoever
 * signed up somewhere and forgot to save it finds it here. They are kept in
 * memory only, and go when the vault locks.
 */
import { shallowRef, watch } from "vue";

import { emptyDraft } from "./kinds";
import type { ItemDraft } from "./api";
import { peekVault } from "./useVault";

export interface MadePassword {
  password: string;
  at: number;
}

const KEEP = 10;

export const madePasswords = shallowRef<MadePassword[]>([]);

export function rememberMade(password: string): void {
  const others = madePasswords.value.filter((made) => made.password !== password);
  madePasswords.value = [{ password, at: Date.now() / 1000 }, ...others].slice(0, KEEP);
}

let next: string | null = null;

/** The next new password starts with this one. */
export function saveNext(password: string): void {
  next = password;
}

export function takeNext(draft: ItemDraft): ItemDraft {
  if (next === null || draft.data.kind !== "login") return draft;
  const password = next;
  next = null;
  return { ...emptyDraft("login", draft), data: { ...draft.data, password } };
}

watch(peekVault().open, (open) => {
  if (open) return;
  madePasswords.value = [];
  next = null;
});
