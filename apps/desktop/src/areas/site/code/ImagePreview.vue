<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import type { IpcError } from "@/ipc/client";

import { readBytes } from "../api";
import { isPicture, mimeOf } from "./paths";

const props = defineProps<{ site: string; path: string; turn: number }>();
defineEmits<{ edit: [path: string] }>();

const url = ref("");
const error = ref("");
const size = ref<{ width: number; height: number; bytes: number } | null>(null);
watch(
  () => [props.path, props.turn] as const,
  async ([path]) => {
    try {
      const bytes = await readBytes(props.site, path);
      if (path !== props.path) return;
      URL.revokeObjectURL(url.value);
      url.value = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(path) }));
      size.value = { width: 0, height: 0, bytes: bytes.length };
      error.value = "";
    } catch (e) {
      error.value = (e as IpcError).message;
    }
  },
  { immediate: true },
);
function measured(event: Event): void {
  const image = event.target as HTMLImageElement;
  if (size.value) size.value = { ...size.value, width: image.naturalWidth, height: image.naturalHeight };
}
const weight = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
onBeforeUnmount(() => URL.revokeObjectURL(url.value));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <p v-if="error" class="m-auto px-6 text-sm text-muted-foreground">{{ error }}</p>
    <template v-else>
      <div class="checkered flex min-h-0 flex-1 items-center justify-center overflow-auto p-8">
        <img v-if="url" :src="url" :alt="path" class="max-h-full max-w-full object-contain" @load="measured" @error="error = 'This image cannot be shown here.'" />
      </div>
      <div class="flex h-11 shrink-0 items-center gap-4 border-t px-4 text-xs text-muted-foreground">
        <span v-if="size?.width">{{ size.width }} × {{ size.height }}</span><span v-if="size">{{ weight(size.bytes) }}</span><span class="flex-1" />
        <Button v-if="isPicture(path)" size="sm" variant="outline" @click="$emit('edit', path)">Edit the image</Button>
      </div>
    </template>
  </div>
</template>

<style>
.checkered {
  background: repeating-conic-gradient(hsl(var(--muted)) 0 25%, hsl(var(--card)) 0 50%) 0 0 / 20px 20px;
}
</style>
