import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  { path: "/docs", name: "docs", meta: { area: "docs" }, component: () => import("./views/HomeView.vue") },
  // A page is at its path: `how/mail`.
  { path: "/docs/:name/:page(.*)?", name: "docs-project", meta: { area: "docs", roomy: true }, component: () => import("./views/ProjectPage.vue") },
];
