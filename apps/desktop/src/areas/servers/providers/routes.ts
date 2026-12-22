import type { RouteRecordRaw } from "vue-router";

/** An account's id is sixteen hex digits, so `add` stays free. */
export const providerRoutes: RouteRecordRaw[] = [
  { path: "/servers/providers", name: "servers-providers", meta: { area: "servers" }, component: () => import("./views/ProvidersView.vue") },
  { path: "/servers/providers/add", name: "servers-providers-add", meta: { area: "servers" }, component: () => import("./views/CatalogueView.vue") },
  {
    path: "/servers/providers/:account([0-9a-f]{16})/:section?",
    name: "servers-provider",
    meta: { area: "servers" },
    component: () => import("./views/AccountView.vue"),
  },
];
