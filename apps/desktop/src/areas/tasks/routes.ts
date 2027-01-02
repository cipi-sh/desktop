import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  { path: "/tasks", name: "tasks", meta: { area: "tasks" }, component: () => import("./views/HomeView.vue") },
  { path: "/tasks/:name", name: "tasks-project", meta: { area: "tasks", roomy: true }, component: () => import("./views/ProjectPage.vue") },
];
