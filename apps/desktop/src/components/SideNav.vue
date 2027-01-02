<script setup lang="ts">
import { computed } from "vue";

import OperationsIndicator from "@/components/OperationsIndicator.vue";
import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import { useDaemon } from "@/composables/useDaemon";
import { useLocalNav } from "@/composables/useLocalNav";

// The Local area's sidebar: the environment's status under the title, then its
// pages with Doctor pinned at the bottom. Settings and the other areas are on
// the rail.

const { connected, unreachable, report } = useDaemon();
const daemonVersion = computed(() => report.value?.daemon_version ?? "");
const nav = useLocalNav();
const groups = computed(() => nav.value.filter((group) => group.id !== "pinned"));
const pinned = computed(() => nav.value.filter((group) => group.id === "pinned"));
</script>

<template>
  <NavPanel title="Local">
    <template #header-end>
      <span
        v-if="connected === true && daemonVersion"
        class="truncate border px-1 py-[2px] font-mono text-[10px] leading-none text-muted-foreground"
        data-testid="daemon-version"
        >v{{ daemonVersion }}</span
      >
    </template>
    <template #status>
      <p
        class="mt-1 flex min-w-0 items-center gap-1.5 text-xs leading-none"
        :class="unreachable ? 'text-destructive' : 'text-muted-foreground'"
        data-testid="daemon-status"
      >
        <span
          class="size-1.5 shrink-0"
          :class="connected === true ? 'bg-live' : unreachable ? 'bg-destructive' : 'bg-muted-foreground'"
          aria-hidden="true"
        />
        <span v-if="connected === true" class="truncate">{{ $t("common.running") }}</span>
        <span v-else-if="unreachable" class="truncate">{{ $t("sideNav.unreachable") }}</span>
        <span v-else class="truncate">{{ $t("sideNav.connecting") }}</span>
      </p>
    </template>

    <NavGroup v-for="group in groups" :key="group.id" :label="group.label" :items="group.items" />

    <template #footer>
      <OperationsIndicator class="px-5" />
      <NavGroup v-for="group in pinned" :key="group.id" :items="group.items" class="-mt-3" />
    </template>
  </NavPanel>
</template>
