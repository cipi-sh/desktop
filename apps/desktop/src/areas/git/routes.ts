import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  {
    path: "/git",
    name: "git",
    meta: { area: "git" },
    component: () => import("./views/HomeView.vue"),
  },
];
