import { computed, ref, watchEffect, type ComputedRef, type Ref } from "vue";

import { useProjects, type Project } from "@/areas/brief/useProjects";
import { useChats, type ChatStore } from "@/areas/site/assistant/useChats";
import { kept } from "@/areas/site/code/settings";
import { useDaemon } from "@/composables/useDaemon";
import { setMcpEnabled } from "@/ipc/client";

import { AGENT, placeOfAll } from "./place";

/** The projects it may work in. None chosen is all of them. */
export const among = kept<string[]>("cipi.agent.among", []);
const turned = ref<boolean | null>(null);

export const agentChats = (): ChatStore => useChats(AGENT);

/** The agent of every project, and what it may reach. Called in a setup. */
export function useAgent(): { chats: ChatStore; projects: ComputedRef<Project[]>; chosen: ComputedRef<Project[]>; cipi: ComputedRef<boolean>; setCipi: (on: boolean) => Promise<void>; ready: Ref<boolean> } {
  const chats = agentChats();
  const { projects, ready } = useProjects();
  const { report, refresh } = useDaemon();
  const cipi = computed(() => turned.value ?? report.value?.mcp_enabled ?? false);
  const chosen = computed(() => projects.value.filter((p) => among.value.includes(p.id)));
  watchEffect(() => chats.settle(placeOfAll(projects.value, cipi.value, chosen.value.map((p) => p.id))));
  return {
    chats, projects, chosen, cipi, ready,
    setCipi: async (on) => {
      await setMcpEnabled(on);
      turned.value = on;
      await refresh();
      turned.value = null;
    },
  };
}
