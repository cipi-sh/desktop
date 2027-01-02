<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { SECTION_LABEL } from "@/components/ui/styles";

import { AS_IT_IS, EFFECTS, isTouched, reset, type Edit } from "../lib/edit";
import { LOOKS } from "../lib/looks";
import { smaller } from "../render";
import { thumbOf, type Picture } from "../store";
import Slider from "./Slider.vue";
import Swatch from "./Swatch.vue";
import { useAmounts } from "./useAmounts";

const props = defineProps<{ picture: Picture }>();
const { move, settle, set } = useAmounts(() => props.picture);

/** The looks on this picture, and not on one of ours. */
const tiny = computed(() => smaller(props.picture.small, 160));
const looks = computed(() => LOOKS.map((l) => ({ ...l, thumb: thumbOf(tiny.value, { ...AS_IT_IS, look: l.id, duo: props.picture.edit.duo }, 132) })));
const PAINT = [{ value: "none", label: "No" }, { value: "tint", label: "Tinted" }, { value: "solid", label: "Flat" }];
</script>

<template>
  <div class="flex flex-col gap-6">
    <section>
      <div class="mb-2 flex h-6 items-center"><h3 class="flex-1" :class="SECTION_LABEL">Look</h3><Button v-if="isTouched(picture.edit, EFFECTS)" variant="ghost" size="sm" class="-mr-2 h-7" @click="set(reset(EFFECTS))">Reset</Button></div>
      <ul class="grid grid-cols-3 gap-2"><li v-for="l in looks" :key="l.id"><button type="button" class="w-full text-left" :aria-pressed="picture.edit.look === l.id" :data-testid="`look-${l.id}`" @click="set({ look: l.id, lookAmount: 100 })"><span class="block aspect-[4/3] w-full border bg-cover bg-center" :class="picture.edit.look === l.id && 'outline outline-2 outline-live'" :style="{ backgroundImage: `url(${l.thumb})` }" /><span class="mt-1 block truncate text-[12px]" :class="picture.edit.look === l.id ? 'font-medium' : 'text-muted-foreground'">{{ l.name }}</span></button></li></ul>
      <div v-if="picture.edit.look === 'duo'" class="mt-3 flex flex-col gap-2"><Swatch label="Where it is dark" :model-value="picture.edit.duo[0]" @update:model-value="move({ duo: [$event, picture.edit.duo[1]] })" @settled="settle" /><Swatch label="Where it is light" :model-value="picture.edit.duo[1]" @update:model-value="move({ duo: [picture.edit.duo[0], $event] })" @settled="settle" /></div>
      <Slider v-if="picture.edit.look !== 'none'" class="mt-3" label="How much" :min="0" :rest="100" :model-value="picture.edit.lookAmount" @update:model-value="move({ lookAmount: $event })" @settled="settle" />
    </section>
    <section>
      <h3 class="mb-2" :class="SECTION_LABEL">All in one colour</h3>
      <SegmentedControl class="w-full" :model-value="picture.edit.paint" :options="PAINT" aria-label="All in one colour" @update:model-value="set({ paint: $event as Edit['paint'] })" />
      <div v-if="picture.edit.paint !== 'none'" class="mt-3 flex flex-col gap-3"><Swatch label="Colour" :model-value="picture.edit.paintColour" @update:model-value="move({ paintColour: $event })" @settled="settle" /><Slider label="How much" :min="0" :rest="100" :model-value="picture.edit.paintAmount" @update:model-value="move({ paintAmount: $event })" @settled="settle" /></div>
      <p v-if="picture.edit.paint === 'solid'" class="mt-2 text-[12.5px] text-muted-foreground">For a logo or an icon: what is transparent stays so.</p>
    </section>
    <section><h3 class="mb-2" :class="SECTION_LABEL">On top</h3><div class="flex flex-col gap-2"><Slider label="Vignette" :min="0" :model-value="picture.edit.vignette" @update:model-value="move({ vignette: $event })" @settled="settle" /><Slider label="Grain" :min="0" :model-value="picture.edit.grain" @update:model-value="move({ grain: $event })" @settled="settle" /><Slider label="Squares" :min="0" :model-value="picture.edit.pixels" @update:model-value="move({ pixels: $event })" @settled="settle" /></div></section>
  </div>
</template>
