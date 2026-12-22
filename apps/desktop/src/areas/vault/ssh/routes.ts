import type { RouteRecordRaw } from "vue-router";

export const sshRoutes: RouteRecordRaw[] = [
  {
    path: "/vault/ssh",
    name: "vault-ssh",
    meta: { area: "vault" },
    component: () => import("./SshView.vue"),
  },
];
