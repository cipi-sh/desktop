import type { Area } from "@/areas/types";
import { AREA_ICONS } from "@/lib/pageIcons";

import { commands } from "./commands";
import Nav from "./Nav.vue";
import { routes } from "./routes";

export const docsArea: Area = {
  id: "docs",
  label: "Docs",
  icon: AREA_ICONS.docs!,
  home: "/docs",
  hint: "How each project works, written once for everybody",
  routes,
  nav: Nav,
  commands,
};
