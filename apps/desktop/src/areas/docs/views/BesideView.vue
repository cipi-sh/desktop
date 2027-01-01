<script setup lang="ts">
import { Lock } from "lucide-vue-next";
import { computed } from "vue";

import type { Beside } from "../useDocs";
import DocText from "../ui/DocText.vue";

/** A page that is kept elsewhere in the project: here only to read. */
const props = defineProps<{ site: string; page: Beside; anchor?: string }>();
defineEmits<{ link: [href: string]; code: [path: string] }>();
const owner = computed(() => (props.page.path.startsWith(".larapilot/") ? "Larapilot" : props.page.path.startsWith(".partitura/") ? "Partitura" : null));
</script>

<template>
  <div class="scrollbar-slim h-full overflow-y-auto bg-card" data-testid="doc-beside">
    <div class="mx-auto max-w-[820px] px-9 pb-20 pt-7">
      <p class="mb-6 flex items-center gap-2.5 border-l-2 border-l-live bg-muted px-3.5 py-2 text-[13px]"><Lock class="size-3.5 shrink-0 text-faint" /><span class="min-w-0 flex-1">{{ owner ? `Written by the commands of ${owner}. Here it is only to read.` : "Kept with the code of the project. Here it is only to read." }}</span><button v-if="!owner" type="button" class="shrink-0 text-brand hover:underline" @click="$emit('code', page.path)">Open in the editor</button></p>
      <DocText :site="site" :page="`../${page.path}`" :text="page.text" :anchor="anchor" @link="$emit('link', $event)" />
    </div>
  </div>
</template>
