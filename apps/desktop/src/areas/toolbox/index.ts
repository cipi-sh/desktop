import type { Area } from "@/areas/types";
import { AREA_ICONS } from "@/lib/pageIcons";

import { commands } from "./commands";
import Nav from "./Nav.vue";
import { routes } from "./routes";

export const toolboxArea: Area = {
  id: "toolbox",
  label: "Toolbox",
  icon: AREA_ICONS.toolbox!,
  home: "/toolbox",
  hint: "Check a site or a project, convert and generate",
  routes,
  nav: Nav,
  commands,
};
