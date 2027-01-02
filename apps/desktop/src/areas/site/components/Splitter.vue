<script setup lang="ts">
/** A border that can be dragged, or moved with the arrows, to size what is on
 *  one side of it. */
const props = defineProps<{
  modelValue: number;
  min: number;
  max: number;
  /** The side what it sizes is on. */
  side: "left" | "right" | "bottom";
  label: string;
}>();
const emit = defineEmits<{ "update:modelValue": [number] }>();

const fit = (size: number): number => Math.round(Math.min(props.max, Math.max(props.min, size)));

function drag(event: PointerEvent): void {
  const line = event.currentTarget as HTMLElement;
  line.setPointerCapture(event.pointerId);
  const start = props.side === "bottom" ? event.clientY : event.clientX;
  const size = props.modelValue;
  const way = props.side === "left" ? 1 : -1;
  const move = (e: PointerEvent): void =>
    emit("update:modelValue", fit(size + way * ((props.side === "bottom" ? e.clientY : e.clientX) - start)));
  const stop = (): void => {
    line.removeEventListener("pointermove", move);
    line.removeEventListener("pointerup", stop);
    line.removeEventListener("pointercancel", stop);
  };
  line.addEventListener("pointermove", move);
  line.addEventListener("pointerup", stop);
  line.addEventListener("pointercancel", stop);
}
function step(event: KeyboardEvent): void {
  const more = { left: "ArrowRight", right: "ArrowLeft", bottom: "ArrowUp" }[props.side];
  const less = { left: "ArrowLeft", right: "ArrowRight", bottom: "ArrowDown" }[props.side];
  if (event.key !== more && event.key !== less) return;
  event.preventDefault();
  emit("update:modelValue", fit(props.modelValue + (event.key === more ? 16 : -16)));
}
</script>

<template>
  <div
    role="separator"
    tabindex="0"
    :aria-label="label"
    :aria-orientation="side === 'bottom' ? 'horizontal' : 'vertical'"
    :aria-valuenow="modelValue"
    :aria-valuemin="min"
    :aria-valuemax="max"
    class="group relative z-10 shrink-0 bg-border outline-none focus-visible:bg-brand"
    :class="side === 'bottom' ? 'h-px cursor-row-resize' : 'w-px cursor-col-resize'"
    @pointerdown.prevent="drag"
    @keydown="step"
  >
    <span
      class="absolute transition-colors group-hover:bg-brand/40"
      :class="side === 'bottom' ? 'inset-x-0 -inset-y-[3px]' : '-inset-x-[3px] inset-y-0'"
    />
  </div>
</template>
