import { createRouter, createWebHashHistory } from "vue-router";

import { AREAS } from "@/areas";

// Hash history: the webview loads from a file/asset origin, so hash routing
// avoids server-rewrite assumptions.
const LAST_AREA_KEY = "cipi.area";

/** Opens the app in the area it was last used in, for those who live in
 *  Servers or in the vault. */
function startPath(): string {
  const last = localStorage.getItem(LAST_AREA_KEY);
  return AREAS.find((area) => area.id === last)?.home ?? "/overview";
}

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/", redirect: startPath },
    {
      // The home/dashboard: a glance at the running system. Owns the daemon-down
      // hero, so it stays reachable when the socket is unreachable.
      path: "/overview",
      name: "overview",
      component: () => import("@/views/OverviewView.vue"),
    },
    {
      // Settings, one section at a time. The route name stays "general" so the
      // tray, the links and the daemon-free set do not change.
      path: "/general/:section",
      name: "general",
      meta: { area: "settings" },
      component: () => import("@/areas/settings/SettingsView.vue"),
    },
    // `title` is the catalog key of each view's own PageHeader title, so the
    // daemon-down screen (rendered by AppShell when the socket is unreachable)
    // shows the same translated toolbar title - without the view's action buttons.
    {
      path: "/php",
      name: "php",
      meta: { title: "nav.php" },
      component: () => import("@/views/PhpView.vue"),
    },
    {
      path: "/node",
      name: "node",
      meta: { title: "nav.node" },
      component: () => import("@/views/NodeView.vue"),
    },
    {
      path: "/sites",
      name: "sites",
      meta: { title: "nav.sites" },
      component: () => import("@/views/SitesView.vue"),
    },
    {
      // One site: its code, its settings, what is online. Its work takes all the
      // room: `SiteTrail`, in its header, has the pages of Local.
      path: "/sites/:name/:tab?",
      name: "site",
      meta: { title: "nav.sites", roomy: "full" },
      component: () => import("@/areas/site/SitePage.vue"),
    },
    {
      path: "/tooling",
      name: "tooling",
      meta: { title: "nav.tooling" },
      component: () => import("@/views/ToolingView.vue"),
    },
    {
      path: "/suite",
      name: "suite",
      meta: { title: "nav.suite" },
      component: () => import("@/views/SuiteView.vue"),
    },
    {
      path: "/services",
      name: "services",
      meta: { title: "nav.services" },
      component: () => import("@/views/ServicesView.vue"),
    },
    {
      path: "/proxies",
      name: "proxies",
      meta: { title: "nav.proxies" },
      component: () => import("@/views/ProxiesView.vue"),
    },
    // The Dumps page became Insights, and Insights a part of Observability;
    // old links and bookmarks land there.
    { path: "/dumps", redirect: "/observe/requests" },
    { path: "/insights", redirect: "/observe/requests" },
    {
      path: "/observe/:section?",
      name: "observe",
      meta: { title: "nav.observability" },
      component: () => import("@/areas/observe/views/ObserveView.vue"),
    },
    {
      path: "/lan",
      name: "lan",
      meta: { title: "nav.lan" },
      component: () => import("@/views/LanView.vue"),
    },
    {
      path: "/integrations",
      name: "integrations",
      meta: { title: "nav.share" },
      component: () => import("@/views/IntegrationsView.vue"),
    },
    {
      // Standalone viewer rendered in the separate "dumps" window (no app shell).
      path: "/dumps-window",
      name: "dumps-window",
      component: () => import("@/views/DumpsWindowView.vue"),
    },
    {
      path: "/mail",
      name: "mail",
      meta: { title: "nav.mail" },
      component: () => import("@/views/MailView.vue"),
    },
    {
      // The separate "Mails" window loads this route. `standalone` tells App.vue
      // to render it bare (no sidebar/titlebar) and skip the daemon poller.
      path: "/mails-viewer",
      name: "mails-viewer",
      meta: { standalone: true },
      component: () => import("@/views/MailsViewerView.vue"),
    },
    {
      // The tray quick panel window loads this route (no app shell).
      path: "/tray-panel",
      name: "tray-panel",
      meta: { standalone: true },
      component: () => import("@/views/TrayPanelView.vue"),
    },
    {
      path: "/doctor",
      name: "doctor",
      meta: { title: "nav.doctor" },
      component: () => import("@/views/DoctorView.vue"),
    },
    { path: "/general", redirect: "/general/app" },
    // The tray's About and "Update…" items navigate to /about.
    { path: "/about", redirect: "/general/about" },
    ...AREAS.flatMap((area) => area.routes),
  ],
});

router.afterEach((to) => {
  if (to.meta.standalone || to.meta.area === "settings") return;
  localStorage.setItem(LAST_AREA_KEY, to.meta.area ?? "local");
});
