import { GitBranch } from "lucide-vue-next";

import type { Area } from "@/areas/types";

import { commands } from "./commands";
import Nav from "./Nav.vue";
import { routes } from "./routes";
import { useGitSignal } from "./store";

export const gitArea: Area = {
  id: "git",
  label: "Git",
  icon: GitBranch,
  home: "/git",
  hint: "Changes, branches and history of your repositories",
  routes,
  nav: Nav,
  commands,
  useSignal: useGitSignal,
};
