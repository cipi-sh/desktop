import { KeyRound } from "lucide-vue-next";
import { computed } from "vue";

import type { Area } from "@/areas/types";

import { watchActivity } from "./activity";
import { vaultCommands } from "./commands";
import Nav from "./Nav.vue";
import { routes } from "./routes";
import { useSessions } from "./ssh/sessions";

export const vaultArea: Area = {
  id: "vault",
  label: "Vault",
  icon: KeyRound,
  home: "/vault",
  hint: "Passwords, SSH and database connections by project",
  routes,
  nav: Nav,
  commands: vaultCommands,
  /** The vault itself has no news; servers left connected are worth a sign. */
  useSignal: () => {
    watchActivity();
    const { openCount } = useSessions();
    return computed(() => {
      const count = openCount.value;
      return count ? { tone: "count", count, title: `${count} ${count === 1 ? "server" : "servers"} connected` } : null;
    });
  },
};
