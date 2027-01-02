import { computed } from "vue";

import type { Area } from "@/areas/types";
import { AREA_ICONS } from "@/lib/pageIcons";

import { commands } from "./commands";
import Nav from "./Nav.vue";
import { routes } from "./routes";
import { agentChats } from "./useAgent";

export const agentArea: Area = {
  id: "agent",
  label: "AI Agent",
  icon: AREA_ICONS.agent!,
  home: "/agent",
  hint: "Claude Code, Codex or Cursor on all your projects",
  routes,
  nav: Nav,
  commands,
  useSignal: () =>
    computed(() => {
      const open = Object.values(agentChats().chats.open);
      return open.some((c) => c.state === "waiting") ? { tone: "warning", title: "The agent waits for your answer" } : null;
    }),
};
