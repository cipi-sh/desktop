import type { RouteRecordRaw } from "vue-router";

export const databaseRoutes: RouteRecordRaw[] = [
  {
    path: "/databases",
    name: "databases",
    meta: { area: "databases" },
    component: () => import("./DatabasesView.vue"),
  },
  {
    path: "/databases/:id",
    name: "database",
    meta: { area: "databases", roomy: true },
    component: () => import("./WorkspaceView.vue"),
  },
];

/** Where the pages were while databases were a part of the vault. */
export const formerDatabaseRoutes: RouteRecordRaw[] = [
  { path: "/vault/databases/:id?", redirect: (to) => ({ path: to.params.id ? `/databases/${String(to.params.id)}` : "/databases", query: to.query }) },
];
