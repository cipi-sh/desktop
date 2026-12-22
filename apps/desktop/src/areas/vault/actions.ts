/** What the user does to items from more than one place, with its toasts. */
import { useToast } from "@/composables/useToast";
import { openInBrowser, type IpcError } from "@/ipc/client";
import { copyWithToast } from "@/lib/toastActions";

import {
  vaultCopy,
  vaultCopyCode,
  vaultCopySecret,
  vaultRestoreItems,
  vaultSetFavorite,
  vaultTouch,
  vaultTrashItems,
  type ItemKind,
  type ItemSummary,
} from "./api";
import { plural } from "./lists";
import { useVault } from "./useVault";

const LABELS: Record<string, string> = {
  username: "Username",
  password: "Password",
  url: "Website",
  secret: "Token",
  notes: "Note",
  history: "Old password",
  host: "Host",
  port: "Port",
  command: "Command",
  directory: "Folder",
  startup_command: "Startup command",
  key_path: "Key file",
  passphrase: "Passphrase",
  private_key: "Private key",
  public_key: "Public key",
  fingerprint: "Fingerprint",
  algorithm: "Type",
  database: "Database",
  path: "File",
  expires_on: "Expires",
};

/** The label of a field by its key: `url:0` is an address. */
export function fieldLabel(key: string, own?: string): string {
  return own ?? LABELS[key.split(":")[0]] ?? key;
}

async function copied(label: string, copy: () => Promise<number | null>): Promise<boolean> {
  const toast = useToast();
  try {
    const seconds = await copy();
    toast.success(`${label} copied`, seconds ? `It leaves the clipboard in ${plural(seconds, "second")}.` : undefined, 2500);
    return true;
  } catch (e) {
    toast.error(`Couldn't copy the ${label.toLowerCase()}`, (e as IpcError).message);
    return false;
  }
}

export const copyField = (id: string, key: string, label = fieldLabel(key)): Promise<boolean> =>
  copied(label, () => vaultCopy(id, key));
export const copyCode = (id: string, at = 0, name = "One-time code"): Promise<boolean> =>
  copied(name, () => vaultCopyCode(id, at));
export const copySecret = (text: string, label: string): Promise<boolean> => copied(label, () => vaultCopySecret(text));
export const copyPlain = (text: string, label: string): Promise<boolean> =>
  copyWithToast(text, { title: `${label} copied` });

/** The field an item is usually opened for. */
export function mainField(kind: ItemKind): { key: string; label: string } | null {
  if (kind === "login") return { key: "password", label: "Password" };
  if (kind === "token") return { key: "secret", label: "Token" };
  if (kind === "ssh_key") return { key: "public_key", label: "Public key" };
  return null;
}

/** An address as typed, with the scheme a browser needs. */
export function browsable(url: string): string | null {
  const text = url.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return text;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/]+:\d+(\/|$)/.test(text)) return null;
  return `https://${text}`;
}

export async function openItemUrl(id: string, url: string): Promise<void> {
  const target = browsable(url);
  if (!target) return;
  try {
    await openInBrowser(target);
    await vaultTouch(id);
  } catch (e) {
    useToast().error("Couldn't open the address", (e as Error).message);
  }
}

export async function toggleFavourite(item: Pick<ItemSummary, "id" | "favorite">): Promise<void> {
  try {
    await vaultSetFavorite(item.id, !item.favorite);
    await useVault().refresh();
  } catch (e) {
    useToast().error("Couldn't change the favourite", (e as IpcError).message);
  }
}

/** Moves items to the trash, with a way back in the toast. */
export async function trashItems(items: readonly Pick<ItemSummary, "id" | "name">[]): Promise<boolean> {
  const toast = useToast();
  const { refresh } = useVault();
  const ids = items.map((i) => i.id);
  const what = items.length === 1 ? items[0].name : plural(items.length, "item");
  try {
    await vaultTrashItems(ids);
    await refresh();
    toast.info(`${what} moved to the trash`, undefined, 8000, {
      label: "Undo",
      run: () => void vaultRestoreItems(ids).then(refresh, (e: IpcError) => toast.error("Couldn't undo", e.message)),
    });
    return true;
  } catch (e) {
    toast.error(`Couldn't move ${what} to the trash`, (e as IpcError).message);
    return false;
  }
}
