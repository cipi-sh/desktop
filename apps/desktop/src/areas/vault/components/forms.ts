/**
 * What the SSH and database areas add to the editor: the forms of their
 * connections, and the dialog that makes a key. They are looked up by name, so
 * the vault works with or without them.
 */
import { defineAsyncComponent, type Component } from "vue";

import ConnectionForm from "./ConnectionForm.vue";

const found = import.meta.glob<{ default: Component }>([
  "../ssh/**/SshForm.vue",
  "../ssh/**/GenerateKeyDialog.vue",
  "../db/**/DatabaseForm.vue",
]);

function part(file: string): Component | null {
  const load = Object.entries(found).find(([path]) => path.endsWith(`/${file}`))?.[1];
  return load ? defineAsyncComponent(() => load().then((module) => module.default)) : null;
}

const SshForm = part("SshForm.vue");

export const CONNECTION_FORMS: Record<"ssh" | "database", Component> = {
  ssh: SshForm ?? ConnectionForm,
  database: part("DatabaseForm.vue") ?? ConnectionForm,
};

/** Whether the form says itself what is missing, beside the field. */
export const saysProblems = (kind: string): boolean => kind === "ssh" && SshForm !== null;

/** `v-model:open`, `name`, `projectId`; says `created` with the new item's id. */
export const GenerateKeyDialog = part("GenerateKeyDialog.vue");

export interface ConnectionContext {
  id: string | null;
  name: string;
  projectId: string | null;
  strict: boolean;
}

/** What the SSH form wants to know besides its fields. */
export function connectionProps(kind: "ssh" | "database", { id, name, projectId, strict }: ConnectionContext): object {
  return kind === "ssh" && SshForm ? { itemId: id, itemName: name, projectId, strict } : {};
}
