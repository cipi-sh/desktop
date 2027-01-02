import type { RouteRecordRaw } from "vue-router";

import { SECTION_PATHS } from "./sections";

export const routes: RouteRecordRaw[] = [
  {
    path: `/vault/:section(${SECTION_PATHS})?`,
    name: "vault",
    meta: { area: "vault" },
    component: () => import("./views/ItemsView.vue"),
  },
  {
    path: "/vault/projects/:projectId",
    name: "vault-project",
    meta: { area: "vault" },
    component: () => import("./views/ProjectView.vue"),
  },
  {
    path: "/vault/generator",
    name: "vault-generator",
    meta: { area: "vault" },
    component: () => import("./views/GeneratorView.vue"),
  },
  {
    path: "/vault/transfer",
    name: "vault-transfer",
    meta: { area: "vault" },
    component: () => import("./views/TransferView.vue"),
  },
  {
    path: "/vault/browsers",
    name: "vault-browsers",
    meta: { area: "vault" },
    component: () => import("./views/BrowsersView.vue"),
  },
  {
    path: "/vault/security",
    name: "vault-security",
    meta: { area: "vault" },
    component: () => import("./views/SecurityView.vue"),
  },
];
