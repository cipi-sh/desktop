<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref } from "vue";

import type { Action } from "./engineApi";

/** What can be done to the code at the cursor. */
const props = defineProps<{ actions: Action[]; at: { left: number; top: number; bottom: number } }>();
const emit = defineEmits<{ choose: [Action]; close: [] }>();

const box = ref<HTMLElement | null>(null);
const on = ref(0);
const style = ref<Record<string, string>>({ visibility: "hidden" });

onMounted(async () => {
  await nextTick();
  const size = box.value?.getBoundingClientRect();
  const height = size?.height ?? 0;
  // Over the line when there is no room below it.
  const below = props.at.bottom + 4 + height < window.innerHeight;
  style.value = {
    left: `${Math.max(8, Math.min(props.at.left, window.innerWidth - (size?.width ?? 0) - 8))}px`,
    top: `${below ? props.at.bottom + 4 : Math.max(8, props.at.top - height - 4)}px`,
  };
  box.value?.focus();
  document.addEventListener("mousedown", outside, true);
});
onUnmounted(() => document.removeEventListener("mousedown", outside, true));
function outside(event: MouseEvent): void {
  if (!box.value?.contains(event.target as Node)) emit("close");
}
function onKeydown(event: KeyboardEvent): void {
  const count = props.actions.length || 1;
  const action = props.actions[on.value];
  if (event.key === "ArrowDown") on.value = (on.value + 1) % count;
  else if (event.key === "ArrowUp") on.value = (on.value + count - 1) % count;
  else if (event.key === "Enter" && action) emit("choose", action);
  else if (event.key === "Escape" || event.key === "Tab") emit("close");
  else return;
  event.preventDefault();
  event.stopPropagation();
}
</script>

<template>
  <Teleport to="body">
    <div ref="box" role="menu" tabindex="-1" aria-label="What can be done here" class="fixed z-50 min-w-56 border bg-popover p-1 text-[13px] text-popover-foreground shadow-md outline-none" :style="style" data-testid="code-actions" @keydown="onKeydown">
      <button v-for="(action, i) in actions" :key="`${action.id}-${action.with}`" type="button" role="menuitem" tabindex="-1" class="block w-full px-2.5 py-1.5 text-left" :class="i === on && 'bg-accent text-accent-foreground'" @mousemove="on = i" @click="emit('choose', action)">{{ action.title }}</button>
      <p v-if="!actions.length" class="px-2.5 py-1.5 text-muted-foreground">Nothing can be changed by itself here.</p>
    </div>
  </Teleport>
</template>
