import { KeyRound } from "lucide-vue-next";
import { computed } from "vue";

import type { Area } from "@/areas/types";

import { watchActivity } from "./activity";
import { vaultCommands } from "./commands";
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
  commands: vaultCommands,
  /** A vault has no news: its cell stays quiet, locked or not. */
  useSignal: () => {
    watchActivity();
    return computed(() => null);
  },
};
