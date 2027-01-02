<script setup lang="ts">
import { Pause, Play, SlidersHorizontal, Trash2 } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { InsightsBusy } from "@/composables/useInsights";
import { cn } from "@/lib/utils";

/**
 * The controls of the requests of a site: pause and resume recording them
 * (what was recorded stays), clear and the settings dialog.
 */
defineProps<{
  site: string | null;
  /** Whether the open site has a tab: recording or paused. */
  tracked: boolean;
  paused: boolean;
  busy: InsightsBusy;
}>();

const emit = defineEmits<{
  togglePause: [];
  clear: [];
  settings: [];
}>();
</script>

<template>
  <div class="flex items-center gap-2" data-testid="insights-actions">
    <Button
      variant="outline"
      size="icon"
      :class="cn('size-8', paused && 'border-brand/45 bg-selected text-brand')"
      :aria-pressed="paused"
      :aria-label="paused ? $t('insights.actions.resume') : $t('insights.actions.pause')"
      :title="paused ? $t('insights.actions.resumeTitle') : $t('insights.actions.pauseTitle')"
      :disabled="!tracked || busy !== null"
      data-testid="pause"
      @click="emit('togglePause')"
    >
      <Play v-if="paused" />
      <Pause v-else />
    </Button>
    <Button
      variant="outline"
      size="icon"
      class="size-8"
      :disabled="!site || busy === 'clear'"
      :aria-label="$t('insights.actions.clear')"
      :title="$t('insights.actions.clearTitle')"
      data-testid="clear"
      @click="emit('clear')"
    >
      <Spinner v-if="busy === 'clear'" />
      <Trash2 v-else />
    </Button>
    <Button
      variant="outline"
      size="icon"
      class="size-8"
      :aria-label="$t('insights.actions.settings')"
      :title="$t('insights.actions.settingsTitle')"
      data-testid="settings"
      @click="emit('settings')"
    >
      <SlidersHorizontal />
    </Button>
  </div>
</template>
