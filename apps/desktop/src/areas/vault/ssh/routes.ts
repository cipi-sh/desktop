import type { RouteRecordRaw } from "vue-router";

const meta = { area: "ssh" } as const;

export const sshRoutes: RouteRecordRaw[] = [
  /** `new` is a connection being written. */
  { path: "/ssh/:id?", name: "ssh", meta, component: () => import("./views/ConnectionsView.vue") },
  { path: "/ssh/keys/:id?", name: "ssh-keys", meta, component: () => import("./views/KeysView.vue") },
  { path: "/ssh/known-hosts", name: "ssh-hosts", meta, component: () => import("./views/KnownHostsView.vue") },
  { path: "/ssh/session/:key", name: "ssh-session", meta: { ...meta, roomy: true }, component: () => import("./views/SessionView.vue") },
];

/** Where the pages were while SSH was a part of the vault. */
export const formerSshRoutes: RouteRecordRaw[] = [
  { path: "/vault/ssh/:rest(.*)*", redirect: (to) => ({ path: `/ssh/${[to.params.rest ?? []].flat().join("/")}`.replace(/\/$/, ""), query: to.query }) },
  { path: "/vault/keys", redirect: "/ssh/keys" },
];
