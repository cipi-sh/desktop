import type { RouteRecordRaw } from "vue-router";

import { databaseRoutes } from "./db/routes";
import { sshRoutes } from "./ssh/routes";

export const routes: RouteRecordRaw[] = [
  {
    path: "/vault",
    name: "vault",
    meta: { area: "vault" },
    component: () => import("./views/HomeView.vue"),
  },
  ...sshRoutes,
  ...databaseRoutes,
];
