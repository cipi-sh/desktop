import type { Area } from "@/areas/types";
import { AREA_ICONS } from "@/lib/pageIcons";

import { commands } from "./commands";
import Nav from "./Nav.vue";
import { routes } from "./routes";

export const briefArea: Area = {
  id: "brief",
  label: "Brief",
  icon: AREA_ICONS.brief!,
  home: "/brief",
  hint: "What each project should become, for you and for the assistants",
  routes,
  nav: Nav,
  commands,
};
