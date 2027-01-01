import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [{ path: "/agent/:chat?", name: "agent", meta: { area: "agent" }, component: () => import("./views/AgentPage.vue") }];
