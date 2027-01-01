import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  { path: "/api", name: "api", meta: { area: "api" }, component: () => import("./views/HomeView.vue") },
  { path: "/api/c/:id", name: "api-collection", meta: { area: "api" }, component: () => import("./views/CollectionView.vue") },
  { path: "/api/r/:id", name: "api-request", meta: { area: "api" }, component: () => import("./views/RequestView.vue") },
];
