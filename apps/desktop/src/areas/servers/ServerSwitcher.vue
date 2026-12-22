<script setup lang="ts">
import { Check, ChevronsUpDown, Search } from "lucide-vue-next";
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxTrigger,
  ComboboxViewport,
} from "reka-ui";
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";

import type { Server } from "./api";
import { serverState } from "./lib/state";
import { SQUARE } from "./ui/Status.vue";
import { useServers } from "./useServers";

/**
 * Which server the pages below are about. Picking another one stays on the
 * same page, so that one can compare a page across servers. The search shows
 * from six servers on; with fewer there is nothing to look for.
 */
const route = useRoute();
const router = useRouter();
const { servers, current } = useServers();

const list = computed(() => servers.value as Server[]);
const searchable = computed(() => list.value.length > 5);

function go(id: unknown): void {
  if (typeof id !== "string" || id === "") return;
  const here = /^\/servers\/[0-9a-f]{10}(\/[^/]+)?/.exec(route.path);
  void router.push(`/servers/${id}${here?.[1] ?? ""}`);
}
</script>

<template>
  <ComboboxRoot v-if="current" :model-value="current.id" :ignore-filter="!searchable" @update:model-value="go">
    <ComboboxAnchor class="mx-3 mt-4 block">
      <ComboboxTrigger
        class="flex w-full items-center gap-2.5 border border-input bg-background px-2.5 py-2 text-left transition-colors hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        aria-label="Change server"
        data-testid="server-switcher"
      >
        <span class="size-2 shrink-0" :class="SQUARE[serverState(current).tone]" :title="serverState(current).word" />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[13.5px] font-semibold leading-tight">{{ current.name }}</span>
          <span class="block truncate text-[11px] leading-tight text-muted-foreground">{{ current.production ? "Production" : (current.hostname ?? current.ip ?? serverState(current).word) }}</span>
        </span>
        <ChevronsUpDown class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
      </ComboboxTrigger>
    </ComboboxAnchor>
    <ComboboxPortal>
      <ComboboxContent position="popper" align="start" :side-offset="4" class="z-50 w-[280px] overflow-hidden border bg-popover text-popover-foreground">
        <div v-if="searchable" class="flex items-center gap-2 border-b px-3">
          <Search class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <ComboboxInput auto-focus placeholder="Find a server" class="h-9 w-full bg-transparent text-[13px] outline-none placeholder:text-muted-foreground" />
        </div>
        <ComboboxEmpty class="px-3 py-5 text-center text-[13px] text-muted-foreground">No server has that name.</ComboboxEmpty>
        <ComboboxViewport class="scrollbar-slim max-h-80 overflow-y-auto py-1">
          <ComboboxItem
            v-for="server in list"
            :key="server.id"
            :value="server.id"
            :text-value="`${server.name} ${server.hostname ?? ''} ${server.ip ?? ''} ${server.url}`"
            class="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 outline-none data-[highlighted]:bg-secondary"
          >
            <span class="size-2 shrink-0" :class="SQUARE[serverState(server).tone]" :title="serverState(server).word" />
            <span class="min-w-0 flex-1">
              <span class="flex items-baseline gap-2">
                <span class="truncate text-[13px] font-medium">{{ server.name }}</span>
                <span v-if="server.production" class="shrink-0 text-[11px] text-warning">Production</span>
              </span>
              <span class="block truncate font-mono text-[11px] text-muted-foreground">{{ server.url.replace(/^https?:\/\//, "") }}</span>
            </span>
            <Check v-if="server.id === current.id" class="size-3.5 shrink-0 text-brand" aria-hidden="true" />
          </ComboboxItem>
        </ComboboxViewport>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>
