import { Database, Gauge, LayoutGrid } from "lucide-vue-next";
import type { Component } from "vue";
import type { RouteRecordRaw } from "vue-router";

/**
 * The pages of a server, once: the sidebar, the routes and the palette are all
 * made from this list, in this order. `path` is under `/servers/:server`; the
 * overview has none.
 */
export interface ServerPageDef {
  path: string;
  label: string;
  icon: Component;
  group: string;
  /** Other words one would look for it with. */
  keywords?: string;
  view: () => Promise<unknown>;
  /** Pages below this one that keep it lit in the sidebar. */
  below?: RouteRecordRaw[];
}

export const SERVER_PAGES: readonly ServerPageDef[] = [
  { path: "", label: "Overview", icon: Gauge, group: "", keywords: "status health home", view: () => import("./views/server/OverviewView.vue") },
  {
    path: "apps",
    label: "Apps",
    icon: LayoutGrid,
    group: "",
    keywords: "sites deploy laravel node",
    view: () => import("./views/apps/AppsView.vue"),
    below: [{ path: "apps/:app/:section?", name: "server-app", component: () => import("./views/apps/AppView.vue"), props: true }],
  },
  {
    path: "databases",
    label: "Databases",
    icon: Database,
    group: "",
    keywords: "mysql mariadb postgresql sql dump restore",
    view: () => import("./views/databases/DatabasesView.vue"),
  },
];

/** `overview`, `apps`…: the route is `server-<name>`. */
export const pageName = (page: ServerPageDef): string => `server-${page.path === "" ? "overview" : page.path}`;
export const pagePath = (server: string, page: Pick<ServerPageDef, "path">): string => `/servers/${server}${page.path ? `/${page.path}` : ""}`;
