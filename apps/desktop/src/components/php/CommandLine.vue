<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { Copy } from "lucide-vue-next";

import { copyWithToast } from "@/lib/toastActions";

/** A command to run in a terminal, with a button that copies it. */
const props = defineProps<{ command: string }>();

const { t } = useI18n();

function copy(): void {
  void copyWithToast(props.command, { title: t("php.terminal.copied"), detail: props.command });
}
</script>

<template>
  <span class="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/50 py-0.5 pl-2 pr-0.5">
    <code class="min-w-0 select-text truncate font-mono text-xs text-foreground">{{ command }}</code>
    <button
      type="button"
      class="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      :aria-label="$t('php.terminal.copy', { command })"
      @click="copy"
    >
      <Copy class="size-3.5" aria-hidden="true" />
    </button>
  </span>
</template>
