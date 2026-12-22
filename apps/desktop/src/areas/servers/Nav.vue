<script setup lang="ts">
import { CloudCog, LayoutDashboard, Plus } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import type { NavItem } from "@/components/shell/types";

import { addingServer } from "./connections/dialogs";
import ConnectionDialogs from "./connections/ConnectionDialogs.vue";
import JobDialog from "./jobs/JobDialog.vue";
import JobDock from "./jobs/JobDock.vue";
import { useJobs } from "./jobs/useJobs";
import { pagePath, SERVER_PAGES } from "./pages";
import ServerSwitcher from "./ServerSwitcher.vue";
import ConfirmHost from "./ui/ConfirmHost.vue";
import { useServers } from "./useServers";

/**
 * The area's sidebar: what is about all servers, then the chosen one with its
 * pages. It stays while the pages change, so the windows any page may open (a
 * job, a question, a connection) live here too.
 */
const { servers, current } = useServers();
const { jobs } = useJobs();

const top = computed<NavItem[]>(() => [
  { to: "/servers", label: "Fleet", icon: LayoutDashboard, exact: true },
  { to: "/servers/providers", label: "Providers", icon: CloudCog },
]);

const groups = computed(() => {
  const server = current.value;
  if (!server) return [];
  const byLabel = new Map<string, NavItem[]>();
  for (const page of SERVER_PAGES) {
    const items = byLabel.get(page.group) ?? [];
    items.push({ to: pagePath(server.id, page), label: page.label, icon: page.icon, exact: page.path === "" });
    byLabel.set(page.group, items);
  }
  return [...byLabel].map(([label, items]) => ({ label, items }));
});
const hasDock = computed(() => jobs.value.some((job) => job.state !== "done"));

/** A page opened from elsewhere may have its link below the fold. */
const route = useRoute();
const links = ref<HTMLElement | null>(null);
async function showCurrent(): Promise<void> {
  await nextTick();
  links.value?.querySelector<HTMLElement>("[aria-current='page']")?.scrollIntoView?.({ block: "nearest" });
}
onMounted(showCurrent);
watch(() => [route.path, groups.value.length], showCurrent);
</script>

<template>
  <NavPanel title="Servers">
    <template #header-end>
      <button
        type="button"
        class="-mr-2 grid size-7 place-items-center text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        aria-label="Add a server"
        title="Add a server"
        @click="addingServer = true"
      >
        <Plus class="size-4" />
      </button>
    </template>
    <div ref="links">
      <NavGroup :items="top" />
      <template v-if="servers.length">
        <div class="sticky top-0 z-10 bg-sidebar pb-1 pt-px"><ServerSwitcher /></div>
        <NavGroup v-for="group in groups" :key="group.label" :label="group.label || undefined" :items="group.items" />
      </template>
    </div>
    <template v-if="hasDock" #footer><JobDock /></template>
  </NavPanel>
  <JobDialog />
  <ConfirmHost />
  <ConnectionDialogs />
</template>
