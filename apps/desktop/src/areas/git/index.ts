import { GitBranch } from "lucide-vue-next";

import type { Area } from "@/areas/types";

import Nav from "./Nav.vue";
import { routes } from "./routes";

export const gitArea: Area = {
  id: "git",
  label: "Git",
  icon: GitBranch,
  home: "/git",
  hint: "Branches here, on origin and on your servers",
  routes,
  nav: Nav,
};
