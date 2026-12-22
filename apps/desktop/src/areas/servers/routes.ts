import type { RouteRecordRaw } from "vue-router";

import { pageName, SERVER_PAGES } from "./pages";
import { providerRoutes } from "./providers/routes";

/** An id is ten hex digits, so `/servers/providers` and the like stay free. */
const SERVER = "/servers/:server([0-9a-f]{10})";

export const routes: RouteRecordRaw[] = [
  { path: "/servers", name: "servers", meta: { area: "servers" }, component: () => import("./views/fleet/FleetView.vue") },
  ...providerRoutes,
  {
    path: SERVER,
    meta: { area: "servers" },
    component: () => import("./views/ServerView.vue"),
    children: SERVER_PAGES.flatMap((page) => [{ path: page.path, name: pageName(page), component: page.view as never }, ...(page.below ?? [])]),
  },
];
