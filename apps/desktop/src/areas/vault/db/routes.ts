import type { RouteRecordRaw } from "vue-router";

export const databaseRoutes: RouteRecordRaw[] = [
  {
    path: "/vault/databases",
    name: "vault-databases",
    meta: { area: "vault" },
    component: () => import("./DatabasesView.vue"),
  },
  {
    path: "/vault/databases/:id",
    name: "vault-database",
    meta: { area: "vault" },
    component: () => import("./WorkspaceView.vue"),
  },
];
