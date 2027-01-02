<script setup lang="ts">
import { ExternalLink, FileText } from "lucide-vue-next";
import { computed, onBeforeUnmount, ref, watch } from "vue";

import { readBytes, readFile } from "@/areas/site/api";
import { mimeOf } from "@/areas/site/code/paths";
import Markdown from "@/components/markdown/Markdown.vue";
import Button from "@/components/ui/Button.vue";
import { openPath, type IpcError } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { FOLDER } from "../api";
import { fileOf, isPicture, isText, sizeIn } from "../lib/files";
import { useBriefs } from "../store";

/** A file that was given: shown when it can be, opened with its program when not. */
const props = defineProps<{ site: string; root: string; path: string }>();
const { piece } = useBriefs();
const at = computed(() => `${FOLDER}/${props.path}`);
const now = computed(() => piece(props.site, props.path));

const [picture, text, error] = [ref(""), ref<string | null>(null), ref("")];
watch(
  () => [props.path, now.value?.changed] as const,
  async ([path]) => {
    try {
      if (isPicture(path)) {
        const bytes = await readBytes(props.site, at.value);
        URL.revokeObjectURL(picture.value);
        picture.value = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(path) }));
      } else if (isText(path)) text.value = (await readFile(props.site, at.value)).text;
      error.value = "";
    } catch (e) {
      error.value = (e as IpcError).message;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => URL.revokeObjectURL(picture.value));
const open = (): void => void toastOnError("Couldn't open it", () => openPath(`${props.root}/${at.value}`));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="brief-document">
    <div class="flex h-11 shrink-0 items-center gap-3 border-b bg-background pl-5 pr-3">
      <p class="min-w-0 flex-1 truncate text-[15px] font-semibold">{{ fileOf(path) }}</p><span v-if="now" class="text-xs text-faint">{{ sizeIn(now.size) }}</span>
      <Button size="sm" variant="outline" @click="open"><ExternalLink />Open with its program</Button><slot name="actions" />
    </div>
    <div class="scrollbar-slim min-h-0 flex-1 overflow-auto bg-card">
      <div v-if="picture" class="flex min-h-full items-center justify-center p-8"><img :src="picture" :alt="fileOf(path)" class="max-h-full max-w-full" /></div>
      <div v-else-if="text !== null" class="mx-auto max-w-[820px] px-8 py-7"><Markdown v-if="/\.md$/i.test(path)" :text="text" /><pre v-else class="select-text whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed">{{ text }}</pre></div>
      <div v-else class="flex h-full flex-col items-center justify-center gap-4 px-8 text-center"><FileText class="size-10 text-faint" aria-hidden="true" /><p class="max-w-sm text-sm text-muted-foreground">{{ error || "Cipi cannot show this kind of file here. The assistants read it from the brief." }}</p></div>
    </div>
  </div>
</template>
