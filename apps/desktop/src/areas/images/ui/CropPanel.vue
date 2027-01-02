<script setup lang="ts">
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw, Scaling } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Switch from "@/components/ui/Switch.vue";
import { SECTION_LABEL } from "@/components/ui/styles";
import { useToast } from "@/composables/useToast";

import { isTouched, PLACE, reset } from "../lib/edit";
import { flipped, frameOf, turned, withRatio } from "../lib/geometry";
import { something } from "../lib/mask";
import { SHAPES, type Shape } from "../lib/shapes";
import { placed } from "../render";
import type { Picture } from "../store";
import { tools } from "../tools";
import Slider from "./Slider.vue";
import { useAmounts } from "./useAmounts";

const props = defineProps<{ picture: Picture }>();
const { move, settle, set } = useAmounts(() => props.picture);
const toast = useToast();

function shape({ id, ratio }: Shape): void {
  tools.shape = id;
  if (ratio === null) return;
  const frame = frameOf(props.picture.whole.size, props.picture.edit);
  set({ crop: withRatio(props.picture.edit.crop, ratio || frame.width / frame.height, frame) });
}
function turn(times: number): void {
  let edit = props.picture.edit;
  for (let i = 0; i < times; i++) edit = { ...edit, ...turned(edit) };
  tools.shape = "free";
  set({ turn: edit.turn, crop: edit.crop });
}
/** Leaves out the empty edges around what is in the picture. */
function trim(): void {
  const box = something(placed(props.picture.small, props.picture.edit, { whole: true, longest: 1200 }));
  if (!box) {
    toast.info("There are no empty edges", "They are transparent, or all of one colour.");
    return;
  }
  tools.shape = "free";
  set({ crop: box });
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <section>
      <div class="mb-2 flex h-6 items-center"><h3 class="flex-1" :class="SECTION_LABEL">Shape</h3><Button v-if="isTouched(picture.edit, PLACE)" variant="ghost" size="sm" class="-mr-2 h-7" data-testid="reset-crop" @click="(tools.shape = 'free'), set(reset(PLACE))">Reset</Button></div>
      <ul class="grid grid-cols-3 gap-1.5"><li v-for="s in SHAPES" :key="s.id"><button type="button" class="flex h-[52px] w-full flex-col items-center justify-center border bg-background text-[13px] hover:bg-accent/60 aria-pressed:border-live aria-pressed:bg-selected aria-pressed:font-medium" :aria-pressed="tools.shape === s.id" :data-testid="`shape-${s.id}`" @click="shape(s)">{{ s.name }}<span v-if="s.text" class="text-[11px] font-normal text-muted-foreground">{{ s.text }}</span></button></li></ul>
      <Button variant="outline" class="mt-2 w-full" data-testid="trim" @click="trim"><Scaling />Cut the empty edges</Button>
    </section>
    <section>
      <h3 class="mb-2" :class="SECTION_LABEL">Turn</h3>
      <div class="grid grid-cols-4 gap-1.5">
        <Button variant="outline" size="icon" class="w-full" title="A quarter to the left" aria-label="A quarter to the left" @click="turn(3)"><RotateCcw /></Button>
        <Button variant="outline" size="icon" class="w-full" title="A quarter to the right" aria-label="A quarter to the right" data-testid="turn" @click="turn(1)"><RotateCw /></Button>
        <Button variant="outline" size="icon" class="w-full" title="As in a mirror" aria-label="As in a mirror" data-testid="flip" @click="set(flipped(picture.edit, true))"><FlipHorizontal2 /></Button>
        <Button variant="outline" size="icon" class="w-full" title="Upside down" aria-label="Upside down" @click="set(flipped(picture.edit, false))"><FlipVertical2 /></Button>
      </div>
      <Slider class="mt-4" label="Tilt" :min="-45" :max="45" unit="°" :model-value="picture.edit.tilt" @update:model-value="move({ tilt: $event })" @settled="settle" />
      <label v-if="picture.edit.tilt" class="mt-2 flex items-center gap-3 text-[13px] text-muted-foreground"><span class="flex-1">Keep the corners, and leave empty what is around</span><Switch :model-value="picture.edit.corners" aria-label="Keep the corners" @update:model-value="set({ corners: $event })" /></label>
    </section>
  </div>
</template>
