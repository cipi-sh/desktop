import type { RouteRecordRaw } from "vue-router";

import { pageName, SERVER_PAGES } from "./pages";

/** An id is ten hex digits, so `/servers/providers` and the like stay free. */
const SERVER = "/servers/:server([0-9a-f]{10})";

export const routes: RouteRecordRaw[] = [
  { path: "/servers", name: "servers", meta: { area: "servers" }, component: () => import("./views/fleet/FleetView.vue") },
  { path: "/servers/providers", name: "servers-providers", meta: { area: "servers" }, component: () => import("./views/ProvidersView.vue") },
  {
    path: SERVER,
    meta: { area: "servers" },
    component: () => import("./views/ServerView.vue"),
    children: SERVER_PAGES.flatMap((page) => [{ path: page.path, name: pageName(page), component: page.view as never }, ...(page.below ?? [])]),
  },
];
