import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  {
    path: "/git",
    name: "git",
    meta: { area: "git" },
    component: () => import("./views/HomeView.vue"),
  },
  {
    path: "/git/:repo/:tab(history|branches|stashes|servers)?",
    name: "git-repository",
    meta: { area: "git" },
    component: () => import("./views/RepositoryPage.vue"),
  },
];
