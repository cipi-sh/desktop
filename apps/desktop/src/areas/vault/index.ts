import { KeyRound } from "lucide-vue-next";

import type { Area } from "@/areas/types";

import Nav from "./Nav.vue";
import { routes } from "./routes";

export const vaultArea: Area = {
  id: "vault",
  label: "Vault",
  icon: KeyRound,
  home: "/vault",
  hint: "Passwords, SSH and database connections by project",
  routes,
  nav: Nav,
};
