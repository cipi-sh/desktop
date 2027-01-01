import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  { path: "/security", name: "security", meta: { area: "security" }, component: () => import("./views/HomeView.vue") },
  { path: "/security/:name", name: "security-site", meta: { area: "security" }, component: () => import("./views/SitePage.vue") },
];
