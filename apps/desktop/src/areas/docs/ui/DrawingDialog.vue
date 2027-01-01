<script setup lang="ts">
import { nextTick, ref, shallowRef, watch } from "vue";

import DrawCanvas from "@/areas/brief/draw/DrawCanvas.vue";
import { empty, isEmpty, type Drawing } from "@/areas/brief/draw/model";
import Button from "@/components/ui/Button.vue";
import Modal from "@/components/ui/Modal.vue";
import { useToast } from "@/composables/useToast";

import { readBlock, writeBlock } from "../lib/diagram";

/** A drawing of a page, in the editor of the drawings. */
const props = defineProps<{ code: string | null }>();
const emit = defineEmits<{ done: [code: string]; close: [] }>();
const toast = useToast();
const canvas = ref<InstanceType<typeof DrawCanvas> | null>(null);
const drawing = shallowRef<Drawing | null>(null);
watch(() => props.code, (code) => {
  drawing.value = code === null ? null : /^(flowchart|graph)?( +\w+)?$/.test(code.trim()) ? empty() : readBlock(code);
  if (code !== null && !drawing.value) {
    toast.info("Cipi draws flowcharts only", "GitHub shows this one. Change it as text.");
    emit("close");
  } else if (code !== null) void nextTick(() => canvas.value?.focus());
}, { immediate: true });
function done(): void {
  canvas.value?.finish();
  const now = drawing.value;
  if (now && !isEmpty(now)) emit("done", writeBlock(now));
  emit("close");
}
</script>

<template>
  <Modal :open="!!drawing" title="Drawing" size="full" :dismissible="false">
    <DrawCanvas v-if="drawing" ref="canvas" class="h-full border" :drawing="drawing" @change="drawing = $event" />
    <template #footer><Button variant="ghost" size="sm" @click="emit('close')">Cancel</Button><Button size="sm" data-testid="drawing-done" @click="done">Done</Button></template>
  </Modal>
</template>
