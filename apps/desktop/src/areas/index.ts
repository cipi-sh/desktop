import { Laptop } from "lucide-vue-next";

import SideNav from "@/components/SideNav.vue";

import { gitArea } from "./git";
import { serversArea } from "./servers";
import type { Area } from "./types";
import { vaultArea } from "./vault";

/** The local environment. Its routes predate areas and stay in `router.ts`. */
export const localArea: Area = {
  id: "local",
  label: "Local",
  icon: Laptop,
  home: "/overview",
  hint: "Your .test sites, PHP, databases and mail",
  routes: [],
  nav: SideNav,
};

/** The rail, top to bottom. */
export const AREAS: readonly Area[] = [localArea, serversArea, vaultArea, gitArea];
