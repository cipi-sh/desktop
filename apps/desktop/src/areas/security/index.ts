import { computed } from "vue";

import type { Area } from "@/areas/types";
import { AREA_ICONS } from "@/lib/pageIcons";

import { commands } from "./commands";
import { pressing, problems, unseen } from "./lib/summary";
import Nav from "./Nav.vue";
import { routes } from "./routes";
import { useSecurity } from "./store";

export const securityArea: Area = {
  id: "security",
  label: "Security",
  icon: AREA_ICONS.security!,
  home: "/security",
  hint: "What is wrong in your sites, looked for all the time",
  routes,
  nav: Nav,
  commands,
  useSignal: () => {
    const { state } = useSecurity();
    return computed(() => {
      const fresh = Object.values(state.reports).flatMap((r) => pressing(r).filter((f) => unseen(r).includes(f)));
      return fresh.length ? { tone: "danger", title: `${problems(fresh.length)} to fix in your sites` } : null;
    });
  },
};
