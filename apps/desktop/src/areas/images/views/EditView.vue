<script setup lang="ts">
import { Crop, Download, Palette, Redo2, Scissors, SlidersHorizontal, Sparkles, SplitSquareHorizontal, Undo2, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

import type { Pixels } from "../lib/edit";
import { frameOf, type Point } from "../lib/geometry";
import { SHAPES } from "../lib/shapes";
import { useImages } from "../store";
import { tools, type Tab } from "../tools";
import ColourPanel from "../ui/ColourPanel.vue";
import CropPanel from "../ui/CropPanel.vue";
import CutPanel from "../ui/CutPanel.vue";
import EffectsPanel from "../ui/EffectsPanel.vue";
import SavePanel from "../ui/SavePanel.vue";
import Stage from "../ui/Stage.vue";
import { useDrop, usePaste } from "../useDrop";
import { useOpen } from "../useOpen";

/** One picture, and everything that can be done to it. */
const route = useRoute();
const router = useRouter();
const { find, step, isDirty, close, beat } = useImages();
const { paths, pasted } = useOpen();
const { over } = useDrop((p) => void paths(p));
usePaste((b, n) => void pasted(b, n));

const picture = computed(() => find(String(route.params.id ?? "")));
const TABS: { id: Tab; name: string; icon: typeof Crop; panel: unknown }[] = [
  { id: "colour", name: "Adjust", icon: SlidersHorizontal, panel: ColourPanel },
  { id: "effects", name: "Effects", icon: Palette, panel: EffectsPanel },
  { id: "crop", name: "Crop", icon: Crop, panel: CropPanel },
  { id: "cut", name: "Cut out", icon: Scissors, panel: CutPanel },
  { id: "save", name: "Save", icon: Download, panel: SavePanel },
];
if (TABS.some((t) => t.id === route.query.tab)) tools.tab = route.query.tab as Tab;
else if (tools.tab === "save") tools.tab = "colour";

const compare = ref(false);
const file = shallowRef<Pixels | null>(null);
const cut = ref<{ pick: (at: Point) => void } | null>(null);
watch([() => picture.value?.id, () => tools.tab], () => (file.value = null));
watch(() => picture.value?.id, () => (tools.shape = "free"));
/** The proportions of the crop, in parts of the frame. */
const ratio = computed(() => {
  void beat.value;
  const shape = SHAPES.find((s) => s.id === tools.shape);
  if (!picture.value || !shape || shape.ratio === null) return null;
  const frame = frameOf(picture.value.whole.size, picture.value.edit);
  return shape.ratio ? (shape.ratio * frame.height) / frame.width : 1;
});
const dirty = computed(() => {
  void beat.value;
  return !!picture.value && isDirty(picture.value);
});

const closing = ref(false);
function leave(sure = false): void {
  if (!picture.value) return;
  if (dirty.value && !sure) return void (closing.value = true);
  const { id, place } = picture.value;
  void router.push(place?.site ? `/images/site/${place.site}` : "/images").then(() => close(id));
}

const mac = isMac();
const key = (k: string, shift = false): string => formatChord({ mod: true, shift, key: k }, mac);
function onKeydown(event: KeyboardEvent): void {
  if (!picture.value || !(mac ? event.metaKey : event.ctrlKey)) return;
  const field = (event.target as HTMLElement | null)?.closest?.("input:not([type=range]), textarea");
  const pressed = event.key.toLowerCase();
  if (pressed === "s") {
    event.preventDefault();
    tools.tab = "save";
  } else if ((pressed === "z" || pressed === "y") && !field) {
    event.preventDefault();
    step(picture.value, pressed === "z" && !event.shiftKey);
  }
}
onMounted(() => window.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div class="relative flex h-full min-h-0 flex-col">
    <PageHeader :title="picture?.name ?? 'Images'" docs="/guide/images">
      <template v-if="picture" #actions>
        <Button variant="ghost" size="icon" class="size-8" :disabled="!picture.before.length" :title="`Undo (${key('z')})`" aria-label="Undo" data-testid="undo" @click="step(picture, true)"><Undo2 /></Button>
        <Button variant="ghost" size="icon" class="size-8" :disabled="!picture.after.length" :title="`Redo (${key('z', true)})`" aria-label="Redo" data-testid="redo" @click="step(picture, false)"><Redo2 /></Button>
        <Button variant="outline" size="sm" :aria-pressed="compare" title="Keep it pressed to see it as it was" data-testid="compare" @pointerdown="compare = true" @pointerup="compare = false" @pointerleave="compare = false" @keydown.space.prevent="compare = true" @keyup.space="compare = false"><SplitSquareHorizontal />Before</Button>
        <Button v-if="tools.tab !== 'save'" size="sm" :title="`Save (${key('s')})`" data-testid="to-save" @click="tools.tab = 'save'"><Download />Save</Button>
        <Button variant="ghost" size="icon" class="-mr-2 size-8 text-muted-foreground" title="Close it" aria-label="Close it" data-testid="close" @click="leave()"><X /></Button>
      </template>
    </PageHeader>

    <EmptyState v-if="!picture" page :icon="Sparkles" title="This picture is not open any more" description="Open it again from where it was."><Button variant="outline" @click="router.push('/images')">Open a picture</Button></EmptyState>
    <div v-else class="flex min-h-0 flex-1">
      <Stage :picture="picture" :compare="compare" :ratio="ratio" :file="file" @pick="cut?.pick($event)"><template #status><span v-if="picture.place?.site" class="min-w-0 truncate">{{ picture.place.site }}/{{ picture.place.path }}</span><span v-if="dirty" class="text-warning">Not saved</span></template></Stage>
      <aside class="flex w-[320px] shrink-0 flex-col border-l bg-card" aria-label="What to do to the picture">
        <div role="tablist" class="grid shrink-0 grid-cols-5 border-b">
          <button v-for="t in TABS" :key="t.id" type="button" role="tab" class="flex flex-col items-center gap-1 border-b-2 border-transparent pb-2 pt-2.5 text-[11.5px] text-muted-foreground hover:text-foreground aria-selected:border-live aria-selected:font-medium aria-selected:text-foreground" :aria-selected="tools.tab === t.id" :data-testid="`tab-${t.id}`" @click="tools.tab = t.id"><component :is="t.icon" class="size-[18px]" aria-hidden="true" />{{ t.name }}</button>
        </div>
        <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto p-5">
          <InfoBanner v-if="picture.moving" variant="warning" class="mb-4">This picture moves. What is saved from here is its first picture, and stands still.</InfoBanner>
          <CutPanel v-if="tools.tab === 'cut'" ref="cut" :picture="picture" />
          <SavePanel v-else-if="tools.tab === 'save'" :picture="picture" @file="file = $event" />
          <component :is="TABS.find((t) => t.id === tools.tab)?.panel" v-else :picture="picture" />
        </div>
      </aside>
    </div>
    <div v-if="over" class="pointer-events-none absolute inset-0 z-20 grid place-items-center border-4 border-live bg-background/80 font-display text-xl font-semibold">Drop it to open it</div>
    <ConfirmDialog v-model:open="closing" title="Close it without saving?" confirm-label="Close it" tone="danger" :icon="X" @confirm="leave(true)">What you did to this picture is lost. The file stays as it was.</ConfirmDialog>
  </div>
</template>
