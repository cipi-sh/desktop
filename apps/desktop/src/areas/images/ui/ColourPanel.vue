<script setup lang="ts">
import { WandSparkles } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import { SECTION_LABEL } from "@/components/ui/styles";

import { COLOUR, isTouched, reset, type Amount } from "../lib/edit";
import { enhance } from "../lib/enhance";
import { pixelsOf } from "../render";
import type { Picture } from "../store";
import Slider from "./Slider.vue";
import { useAmounts } from "./useAmounts";

const props = defineProps<{ picture: Picture }>();
const { move, settle, set } = useAmounts(() => props.picture);

interface Row {
  key: Amount;
  label: string;
  min?: number;
  max?: number;
  unit?: string;
  track?: string;
}
const GROUPS: { title: string; rows: Row[] }[] = [
  { title: "Light", rows: [{ key: "light", label: "Brightness" }, { key: "contrast", label: "Contrast" }, { key: "highlights", label: "Highlights" }, { key: "shadows", label: "Shadows" }, { key: "whites", label: "Whites" }, { key: "blacks", label: "Blacks" }] },
  {
    title: "Colour",
    rows: [
      { key: "saturation", label: "Saturation", track: "linear-gradient(to right, #8b8f8c, #c2410c, #dc2626)" },
      { key: "vibrance", label: "Vibrance" },
      { key: "warmth", label: "Warmth", track: "linear-gradient(to right, #3b82f6, #d4d4d4, #f59e0b)" },
      { key: "tint", label: "Tint", track: "linear-gradient(to right, #22c55e, #d4d4d4, #d946ef)" },
      { key: "hue", label: "Hue", min: -180, max: 180, unit: "°", track: "linear-gradient(to right, #06b6d4, #3b82f6, #a855f7, #ef4444, #eab308, #22c55e, #06b6d4)" },
    ],
  },
  { title: "Detail", rows: [{ key: "sharpness", label: "Sharpness", min: 0 }, { key: "blur", label: "Blur", min: 0 }] },
];
const better = (): void => set({ ...reset(COLOUR), ...enhance(pixelsOf(props.picture.small.canvas)) });
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex gap-2"><Button class="flex-1" data-testid="enhance" @click="better"><WandSparkles />Enhance it</Button><Button variant="outline" :disabled="!isTouched(picture.edit, COLOUR)" data-testid="reset-colour" @click="set(reset(COLOUR))">Reset</Button></div>
    <section v-for="g in GROUPS" :key="g.title"><h3 class="mb-2" :class="SECTION_LABEL">{{ g.title }}</h3><div class="flex flex-col gap-2"><Slider v-for="r in g.rows" :key="r.key" :label="r.label" :min="r.min" :max="r.max" :unit="r.unit" :track="r.track" :model-value="picture.edit[r.key]" @update:model-value="move({ [r.key]: $event })" @settled="settle" /></div></section>
  </div>
</template>
