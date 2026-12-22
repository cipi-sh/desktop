<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";

import { useServer } from "../useServer";

/**
 * A page of a server: the toolbar with its title and actions, then the
 * content in a column. `fill` gives the content the whole room, for a page
 * that scrolls by itself (a list with a detail, a log).
 */
defineProps<{ title: string; fill?: boolean; refreshing?: boolean; onRefresh?: () => void }>();
const { server } = useServer();
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader :title="title">
      <template #actions>
        <Button
          v-if="onRefresh"
          variant="ghost"
          size="icon"
          class="size-8"
          :disabled="refreshing"
          aria-label="Read again"
          title="Read again"
          @click="onRefresh"
        >
          <RefreshCw :class="refreshing ? 'animate-spin' : ''" />
        </Button>
        <slot name="actions" />
      </template>
    </PageHeader>
    <div v-if="fill" class="min-h-0 flex-1"><slot /></div>
    <div v-else class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-[1120px] space-y-8 px-6 pb-16 pt-6"><slot :server="server" /></div>
    </div>
  </div>
</template>
