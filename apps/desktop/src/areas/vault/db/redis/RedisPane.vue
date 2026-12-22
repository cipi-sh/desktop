<script setup lang="ts">
import { computed, ref } from "vue";

import { cn } from "@/lib/utils";

import type { Workspace } from "../workspace";
import KeyView from "./KeyView.vue";
import RedisConsole from "./RedisConsole.vue";
import ServerInfo from "./ServerInfo.vue";
import { loadKey, redisSpace } from "./store";

/** The right side of a Redis workspace: a key, the console, the server. */
const props = defineProps<{ ws: Workspace }>();
const emit = defineEmits<{ create: [] }>();
const space = computed(() => redisSpace(props.ws));
const info = ref<InstanceType<typeof ServerInfo> | null>(null);
const VIEWS = [
  { value: "key", label: "Key" },
  { value: "console", label: "Console" },
  { value: "server", label: "Server" },
] as const;

defineExpose({
  refresh: () => {
    if (space.value.view === "server") void info.value?.refresh();
    else if (space.value.view === "key") void loadKey(props.ws);
  },
});
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <div class="flex h-9 shrink-0 items-stretch border-b bg-background" role="tablist" aria-label="What to show">
      <button
        v-for="v in VIEWS"
        :key="v.value"
        type="button"
        role="tab"
        :aria-selected="space.view === v.value"
        :class="cn('relative border-r px-4 text-[13px]', space.view === v.value ? 'bg-card font-medium' : 'text-muted-foreground hover:text-foreground')"
        @click="space.view = v.value"
      >
        {{ v.label }}
        <span v-if="space.view === v.value" class="absolute inset-x-0 top-0 h-0.5 bg-live" aria-hidden="true" />
      </button>
    </div>
    <div class="flex min-h-0 flex-1 flex-col">
      <KeyView v-if="space.view === 'key'" :ws="ws" @create="emit('create')" />
      <RedisConsole v-else-if="space.view === 'console'" :ws="ws" />
      <ServerInfo v-else ref="info" :ws="ws" />
    </div>
  </div>
</template>
