import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  {
    path: "/vault",
    name: "vault",
    meta: { area: "vault" },
    component: () => import("./views/HomeView.vue"),
  },
];
