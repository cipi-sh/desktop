<script lang="ts">
import { openThumb } from "../thumbs";
</script>
<script setup lang="ts">
import { ImageOff } from "lucide-vue-next";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import type { Place } from "../backend";

/** A picture in small, read only once it is on screen. */
const props = defineProps<{ place: Place; /** When the file changed: then it is read again. */ at: number }>();
const root = ref<HTMLElement | null>(null);
const src = ref("");
const broken = ref(false);
let watcher: IntersectionObserver | null = null;
let near = false;

async function load(): Promise<void> {
  broken.value = false;
  try {
    src.value = await openThumb(props.place, props.at);
  } catch {
    broken.value = true;
  }
}
onMounted(() => {
  if (typeof IntersectionObserver === "undefined") return void load();
  watcher = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting || near) return;
      near = true;
      watcher?.disconnect();
      void load();
    },
    { rootMargin: "300px" },
  );
  if (root.value) watcher.observe(root.value);
});
onBeforeUnmount(() => watcher?.disconnect());
watch(() => [props.place.path, props.at], () => near && void load());
</script>

<template>
  <span ref="root" class="checks relative grid size-full place-items-center overflow-hidden"><img v-if="src" :src="src" alt="" class="absolute inset-0 size-full object-scale-down" draggable="false" /><ImageOff v-else-if="broken" class="size-5 text-faint" aria-label="It cannot be opened" /></span>
</template>

<style scoped>
.checks {
  background-color: hsl(var(--muted));
}
</style>
