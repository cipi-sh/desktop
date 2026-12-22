/**
 * The forms of connections belong to the SSH and database areas. They are
 * looked up by path, so the vault works with or without them.
 */
import { defineAsyncComponent, type Component } from "vue";

import ConnectionForm from "./ConnectionForm.vue";

const found = import.meta.glob<{ default: Component }>(["../ssh/SshForm.vue", "../db/DatabaseForm.vue"]);

function form(path: string): Component {
  const load = found[path];
  return load ? defineAsyncComponent(() => load().then((module) => module.default)) : ConnectionForm;
}

export const CONNECTION_FORMS: Record<"ssh" | "database", Component> = {
  ssh: form("../ssh/SshForm.vue"),
  database: form("../db/DatabaseForm.vue"),
};
