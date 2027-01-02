<script setup lang="ts">
import { Brush, Eraser, Pipette, Scissors, Undo2 } from "lucide-vue-next";
import { listen } from "@tauri-apps/api/event";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { bytes } from "@/areas/toolbox/lib/words";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";
import { SECTION_LABEL } from "@/components/ui/styles";
import type { IpcError } from "@/ipc/client";

import { finder } from "../backend";
import { hex, lightOf } from "../lib/colour";
import type { Pixels } from "../lib/edit";
import type { Point } from "../lib/geometry";
import { both, colourAround, maskSize, taken, withoutColour } from "../lib/mask";
import { pixelsOf, smaller } from "../render";
import { cutSubject, useImages, type Picture } from "../store";
import { tools, type Picked } from "../tools";
import Slider from "./Slider.vue";
import Swatch from "./Swatch.vue";
import { useAmounts } from "./useAmounts";

const props = defineProps<{ picture: Picture }>();
const { find, change } = useImages();
const { move, settle, set } = useAmounts(() => props.picture);

// ── the subject ──
const ready = ref(true);
const size = ref(0);
const working = ref(false);
const arrived = ref(0);
const problem = ref("");
const note = ref("");
let deaf: (() => void) | undefined;
onMounted(() => {
  void finder().then((f) => {
    ready.value = f.ready;
    size.value = f.size;
  }, () => {});
  void listen<[number, number]>("images-arriving", ({ payload }) => (arrived.value = payload[0])).then((stop) => (deaf = stop), () => {});
});
onBeforeUnmount(() => {
  deaf?.();
  tools.hand = "move";
});
async function subject(): Promise<void> {
  const { id } = props.picture;
  [working.value, problem.value, note.value, arrived.value] = [true, "", "", 0];
  try {
    const more = await cutSubject(props.picture);
    ready.value = true;
    const picture = find(id);
    if (!picture) return;
    change(picture, more);
    const part = more.mask ? taken(more.mask) : 0;
    if (part < 0.01) note.value = "It found no background to take away. Take a colour away, or use the brush.";
    else if (part > 0.97) note.value = "Hardly anything is left: this picture has no clear subject. Undo it, and use the brush.";
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    working.value = false;
  }
}

// ── a colour ──
const source = ref<{ id: string; pixels: Pixels } | null>(null);
/** The picture at the size of its mask. */
function pixels(): Pixels {
  if (source.value?.id !== props.picture.id) {
    const { width, height } = maskSize(props.picture.whole.size);
    source.value = { id: props.picture.id, pixels: pixelsOf(smaller(props.picture.whole, Math.max(width, height)).canvas) };
  }
  return source.value!.pixels;
}
const around = computed(() => colourAround(pixelsOf(props.picture.small.canvas)));
const nameOf = (colour: [number, number, number]): string => {
  const spread = Math.max(...colour) - Math.min(...colour);
  if (spread < 24) return lightOf(colour) > 225 ? "white" : lightOf(colour) < 30 ? "black" : "grey";
  return hex(colour);
};
const picked = ref<Picked | null>(null);
watch([() => props.picture.id, () => props.picture.edit.mask === null], () => {
  if (!props.picture.edit.mask) picked.value = null;
});
function without(): Partial<Picture["edit"]> {
  const { colour, at, before } = picked.value!;
  const all = pixels();
  return { mask: both(before, withoutColour(all, colour, tools.tolerance, tools.touching ? { x: at.x * all.width, y: at.y * all.height } : null)) };
}
function pick(at: Point): void {
  const all = pixels();
  const i = (Math.min(all.height - 1, Math.floor(at.y * all.height)) * all.width + Math.min(all.width - 1, Math.floor(at.x * all.width))) * 4;
  picked.value = { colour: [all.data[i]!, all.data[i + 1]!, all.data[i + 2]!], at, before: props.picture.edit.mask };
  set(without());
}
defineExpose({ pick });
const pickAround = (): void => {
  tools.touching = true;
  pick({ x: 0, y: 0 });
};
const hold = (hand: typeof tools.hand): void => void (tools.hand = tools.hand === hand ? "move" : hand);
function putBack(): void {
  picked.value = null;
  note.value = "";
  set({ mask: null });
}
const HANDS = [{ id: "erase" as const, name: "Erase", icon: Eraser }, { id: "restore" as const, name: "Bring back", icon: Brush }];
</script>

<template>
  <div class="flex flex-col gap-6">
    <section>
      <Button class="w-full" :disabled="working" data-testid="cut" @click="subject"><Spinner v-if="working" class="size-4" /><Scissors v-else />Remove the background</Button>
      <p class="mt-2 text-[12.5px] leading-relaxed text-muted-foreground" aria-live="polite">{{ working ? (!ready && size ? (arrived < size ? `Getting ready: ${bytes(arrived)} of ${bytes(size)}` : "Looking for the subject") : "Looking for the subject") : ready ? "It is done here: the picture stays on this computer." : `It is done here: the picture stays on this computer. The first time it downloads ${bytes(size)}.` }}</p>
      <InfoBanner v-if="problem" variant="destructive" class="mt-2">{{ problem }}</InfoBanner>
      <InfoBanner v-else-if="note" variant="info" class="mt-2">{{ note }}</InfoBanner>
      <Button v-if="picture.edit.mask" variant="outline" size="sm" class="mt-2 w-full" data-testid="put-back" @click="putBack"><Undo2 />Bring everything back</Button>
    </section>

    <section>
      <h3 class="mb-2" :class="SECTION_LABEL">A colour</h3>
      <div class="flex flex-col gap-2">
        <Button v-if="around && !picture.edit.mask" variant="outline" data-testid="around" @click="pickAround"><span class="size-4 border" :style="{ background: hex(around) }" />Take away the {{ nameOf(around) }} around</Button>
        <Button variant="outline" :aria-pressed="tools.hand === 'pick'" class="aria-pressed:border-live aria-pressed:bg-selected" data-testid="pick" @click="hold('pick')"><Pipette />{{ tools.hand === "pick" ? "Click it in the picture" : "Take a colour away" }}</Button>
        <template v-if="picked">
          <div class="mt-1 flex items-center gap-2 text-[13px]"><span class="size-5 border" :style="{ background: hex(picked.colour) }" /><span class="flex-1">Without this colour</span><span class="font-mono text-[12px] uppercase text-muted-foreground">{{ hex(picked.colour) }}</span></div>
          <Slider label="How close to it" :min="0" :rest="12" :model-value="tools.tolerance" @update:model-value="(tools.tolerance = $event), move(without())" @settled="settle" />
          <label class="flex items-center gap-3 text-[13px] text-muted-foreground"><span class="flex-1">Only where it touches the place you clicked</span><Switch :model-value="tools.touching" aria-label="Only where it touches" @update:model-value="(tools.touching = $event), set(without())" /></label>
        </template>
      </div>
    </section>

    <section>
      <h3 class="mb-2" :class="SECTION_LABEL">By hand</h3>
      <div class="grid grid-cols-2 gap-1.5"><Button v-for="h in HANDS" :key="h.id" variant="outline" :aria-pressed="tools.hand === h.id" class="aria-pressed:border-live aria-pressed:bg-selected" :data-testid="h.id" @click="hold(h.id)"><component :is="h.icon" />{{ h.name }}</Button></div>
      <div v-if="tools.hand === 'erase' || tools.hand === 'restore'" class="mt-3 flex flex-col gap-2"><Slider label="Size" :min="4" :max="400" :rest="60" :model-value="tools.size" @update:model-value="tools.size = $event" /><Slider label="Softness" :min="0" :rest="40" :model-value="tools.softness" @update:model-value="tools.softness = $event" /></div>
    </section>

    <section>
      <h3 class="mb-2" :class="SECTION_LABEL">See through it</h3>
      <div class="flex flex-col gap-2">
        <Slider label="Opacity" :min="0" :rest="100" unit="%" :model-value="picture.edit.opacity" @update:model-value="move({ opacity: $event })" @settled="settle" />
        <Slider label="Round corners" :min="0" :model-value="picture.edit.round" @update:model-value="move({ round: $event })" @settled="settle" />
        <label class="mt-1 flex items-center gap-3 text-[13px]"><span class="flex-1">A colour behind</span><Switch :model-value="picture.edit.behind !== null" aria-label="A colour behind" data-testid="behind" @update:model-value="set({ behind: $event ? '#ffffff' : null })" /></label>
        <Swatch v-if="picture.edit.behind !== null" label="Behind" :model-value="picture.edit.behind" @update:model-value="move({ behind: $event })" @settled="settle" />
      </div>
    </section>
  </div>
</template>
