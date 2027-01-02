import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  { path: "/images", name: "images", meta: { area: "images" }, component: () => import("./views/HomeView.vue") },
  { path: "/images/edit/:id", name: "images-edit", meta: { area: "images" }, component: () => import("./views/EditView.vue") },
  { path: "/images/site/:name", name: "images-site", meta: { area: "images" }, component: () => import("./views/SiteView.vue") },
  { path: "/images/many", name: "images-many", meta: { area: "images" }, component: () => import("./views/ManyView.vue") },
];
