import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  { path: "/brief", name: "brief", meta: { area: "brief" }, component: () => import("./views/HomeView.vue") },
  // What is open of it: `notes/2027-01-08-less-paper.md`.
  { path: "/brief/:name/:item(.*)?", name: "brief-project", meta: { area: "brief", roomy: true }, component: () => import("./views/ProjectPage.vue") },
];
