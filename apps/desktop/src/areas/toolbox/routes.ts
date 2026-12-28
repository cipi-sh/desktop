import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  {
    path: "/toolbox",
    name: "toolbox",
    meta: { area: "toolbox" },
    component: () => import("./views/HomeView.vue"),
  },
  {
    path: "/toolbox/:tool",
    name: "toolbox-tool",
    meta: { area: "toolbox" },
    component: () => import("./views/ToolView.vue"),
  },
];
