import type { RouteRecordRaw } from "vue-router";

const meta = { area: "vault" } as const;

export const sshRoutes: RouteRecordRaw[] = [
  /** `new` is a connection being written. */
  { path: "/vault/ssh/:id?", name: "vault-ssh", meta, component: () => import("./views/ConnectionsView.vue") },
  { path: "/vault/ssh/keys/:id?", name: "vault-ssh-keys", meta, component: () => import("./views/KeysView.vue") },
  { path: "/vault/ssh/known-hosts", name: "vault-ssh-hosts", meta, component: () => import("./views/KnownHostsView.vue") },
  { path: "/vault/ssh/session/:key", name: "vault-ssh-session", meta, component: () => import("./views/SessionView.vue") },
];
