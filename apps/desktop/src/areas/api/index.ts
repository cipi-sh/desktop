import type { Area } from "@/areas/types";
import { AREA_ICONS } from "@/lib/pageIcons";

import { commands } from "./commands";
import Nav from "./Nav.vue";
import { routes } from "./routes";

export const apiArea: Area = {
  id: "api",
  label: "API",
  icon: AREA_ICONS.api!,
  home: "/api",
  hint: "Try the APIs of your sites, and any other",
  routes,
  nav: Nav,
  commands,
};
