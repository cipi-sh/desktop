<script setup lang="ts">
import { Check, CircleStop, FolderOpen, Images, Plus, Shrink, TriangleAlert, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";

import { replaceInFiles, searchFiles } from "@/areas/site/api";
import { bytes } from "@/areas/toolbox/lib/words";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { pickDirectory } from "@/ipc/client";

import type { Place } from "../backend";
import { baseOf, compared, formatInfo, formatOf, isUpload, lookFor, renamed, type Format } from "../lib/files";
import { batch, cook, keyOf, save, useAssets, type Recipe } from "../store";
import Slider from "../ui/Slider.vue";
import Thumb from "../ui/Thumb.vue";
import { useDrop } from "../useDrop";
import { useOpen } from "../useOpen";

/** The same thing done to many pictures, one after the other. */
const { paths, choose } = useOpen();
const { over } = useDrop((p) => void paths(p, true));
const { look } = useAssets();

const recipe = reactive<Recipe>({ format: "webp", quality: 82, longest: 1920, enhance: false, cut: false });
const KINDS = [{ value: "same", label: "Same" }, { value: "webp", label: "WebP" }, { value: "avif", label: "AVIF" }, { value: "jpeg", label: "JPEG" }, { value: "png", label: "PNG" }];
const SIDES = [{ value: "0", label: "Any" }, { value: "2560", label: "2560" }, { value: "1920", label: "1920" }, { value: "1280", label: "1280" }, { value: "640", label: "640" }];
watch(() => recipe.format, (f) => (recipe.quality = f === "same" ? 82 : formatInfo(f).quality));

type Where = "beside" | "instead" | "folder";
const inSites = computed(() => batch.value.some((b) => b.place.site));
const where = ref<Where>("beside");
const folder = ref("");
const WHERES = computed(() => [{ value: "beside", label: "Beside them" }, { value: "instead", label: "In their place" }, ...(inSites.value ? [] : [{ value: "folder", label: "Elsewhere" }])]);
async function pickWhere(next: string): Promise<void> {
  if (next === "folder") {
    const chosen = await pickDirectory();
    if (!chosen) return;
    folder.value = chosen;
  }
  where.value = next as Where;
}
const follow = ref(true);
const uploads = computed(() => where.value === "instead" && batch.value.some((b) => isUpload(b.place.path) && formatFor(b.place) !== formatOf(b.place.path)));

interface Made {
  state: "waiting" | "working" | "done" | "kept" | "failed";
  size?: number;
  name?: string;
  problem?: string;
}
const made = reactive(new Map<string, Made>());
const running = ref(false);
let stopped = false;
const finished = computed(() => [...made.values()].filter((m) => m.state === "done" || m.state === "kept" || m.state === "failed").length);
const ended = computed(() => !running.value && finished.value > 0);
const before = computed(() => batch.value.reduce((n, b) => n + (["done", "kept"].includes(made.get(keyOf(b.place))?.state ?? "") ? b.weight : 0), 0));
const after = computed(() => [...made.values()].reduce((n, m) => n + (m.size ?? 0), 0));
const total = computed(() => batch.value.reduce((n, b) => n + b.weight, 0));

/** What cannot be written again as it is becomes a WebP. */
const formatFor = (place: Place): Format => (recipe.format === "same" ? (formatOf(place.path) ?? "webp") : recipe.format);
function target(place: Place, format: Format): Place {
  if (where.value === "folder") return { site: null, path: `${folder.value}/${baseOf(renamed(place.path, format))}` };
  const to = renamed(place.path, format);
  return { ...place, path: where.value === "beside" && to === place.path ? renamed(place.path, format, "-small") : to };
}
async function run(): Promise<void> {
  [running.value, stopped] = [true, false];
  made.clear();
  for (const b of batch.value) made.set(keyOf(b.place), { state: "waiting" });
  const sites = new Set<string>();
  for (const { place, weight } of batch.value) {
    if (stopped) break;
    const key = keyOf(place);
    made.set(key, { state: "working" });
    try {
      const format = formatFor(place);
      const { bytes: file } = await cook(place, recipe, format);
      // Nothing would be won: a small file is often as small as it can be.
      if (file.length >= weight && format === formatOf(place.path) && !recipe.enhance && !recipe.cut) {
        made.set(key, { state: "kept", size: weight });
        continue;
      }
      const to = target(place, format);
      await save(to, file, where.value === "instead" ? place : null);
      if (place.site && where.value === "instead" && follow.value && to.path !== place.path) {
        const ask = { text: lookFor(place.path), case: true };
        const users = (await searchFiles(place.site, ask)).files.map((f) => f.path);
        if (users.length) await replaceInFiles(place.site, ask, lookFor(to.path), users);
      }
      if (place.site) sites.add(place.site);
      made.set(key, { state: "done", size: file.length, name: baseOf(to.path) });
    } catch (e) {
      made.set(key, { state: "failed", problem: (e as Error).message });
    }
  }
  for (const [key, m] of made) if (m.state === "waiting" || m.state === "working") made.delete(key);
  running.value = false;
  for (const s of sites) void look(s).catch(() => {});
}
const halt = (): void => void (stopped = true);
onBeforeUnmount(halt);
function leaveOut(place: Place): void {
  batch.value = batch.value.filter((b) => keyOf(b.place) !== keyOf(place));
  made.delete(keyOf(place));
}
function clear(): void {
  batch.value = [];
  made.clear();
}
watch([() => ({ ...recipe }), where], () => !running.value && made.clear());
watch(inSites, (yes) => yes && where.value === "folder" && (where.value = "beside"));
</script>

<template>
  <div class="relative flex h-full min-h-0 flex-col">
    <PageHeader title="Many at once" docs="/guide/images">
      <template v-if="batch.length" #actions><Button variant="ghost" size="sm" :disabled="running" @click="clear">Empty it</Button><Button variant="outline" size="sm" :disabled="running" @click="choose(true)"><Plus />Add</Button></template>
    </PageHeader>
    <EmptyState v-if="!batch.length" page :icon="Images" title="Make many pictures lighter" description="Drop them here, or a whole folder. Or choose them among those of a site."><Button data-testid="choose" @click="choose(true)"><FolderOpen />Choose the pictures</Button></EmptyState>
    <div v-else class="flex min-h-0 flex-1">
      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <ul class="divide-y" :class="CARD">
          <li v-for="b in batch" :key="keyOf(b.place)" class="group flex items-center gap-4 px-3 py-2" :data-testid="`row-${baseOf(b.place.path)}`">
            <span class="h-11 w-14 shrink-0 border"><Thumb :place="b.place" :at="0" /></span>
            <span class="min-w-0 flex-1"><span class="block truncate text-[13.5px] font-medium">{{ made.get(keyOf(b.place))?.name ?? baseOf(b.place.path) }}</span><span class="block truncate font-mono text-[11.5px] text-muted-foreground" :class="made.get(keyOf(b.place))?.problem && '!font-sans !text-[12.5px] !text-destructive'">{{ made.get(keyOf(b.place))?.problem ?? [bytes(b.weight), b.size && `${b.size.width}×${b.size.height}`].filter(Boolean).join("  ") }}</span></span>
            <template v-if="made.get(keyOf(b.place))">
              <span v-if="made.get(keyOf(b.place))?.state === 'done'" class="flex items-center gap-3 text-[13px]"><span class="font-mono">{{ bytes(made.get(keyOf(b.place))?.size ?? 0) }}</span><span class="w-24 text-right text-success">{{ compared(b.weight, made.get(keyOf(b.place))?.size ?? 0) }}</span><Check class="size-4 text-success" /></span>
              <span v-else-if="made.get(keyOf(b.place))?.state === 'kept'" class="text-[13px] text-muted-foreground">Already as small as it can be</span>
              <Spinner v-else-if="made.get(keyOf(b.place))?.state === 'working'" class="size-4 text-brand" />
              <TriangleAlert v-else-if="made.get(keyOf(b.place))?.state === 'failed'" class="size-4 text-destructive" />
            </template>
            <Button v-if="!running && !made.size" variant="ghost" size="icon" class="size-7 opacity-0 focus-visible:opacity-100 group-hover:opacity-100" :aria-label="`Leave out ${baseOf(b.place.path)}`" @click="leaveOut(b.place)"><X /></Button>
          </li>
        </ul>
      </div>
      <aside class="flex w-[320px] shrink-0 flex-col border-l bg-card" aria-label="What to do to them">
        <div class="scrollbar-slim flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5">
          <section><h3 class="mb-2" :class="SECTION_LABEL">Kind of file</h3><SegmentedControl :model-value="recipe.format" :options="KINDS" :disabled="running" aria-label="Kind of file" data-testid="kind" @update:model-value="recipe.format = $event as Recipe['format']" /><Slider class="mt-3" label="Quality" :min="10" :rest="recipe.format === 'same' ? 82 : formatInfo(recipe.format).quality" :model-value="recipe.quality" @update:model-value="recipe.quality = $event" /></section>
          <section><h3 class="mb-2" :class="SECTION_LABEL">Longest side, at most</h3><SegmentedControl :model-value="String(recipe.longest ?? 0)" :options="SIDES" :disabled="running" aria-label="Longest side" @update:model-value="recipe.longest = Number($event) || null" /></section>
          <section><h3 class="mb-2" :class="SECTION_LABEL">And also</h3><label class="flex items-center gap-3 py-1 text-[13.5px]"><span class="flex-1">Enhance each one</span><Switch v-model="recipe.enhance" :disabled="running" aria-label="Enhance each one" data-testid="enhance" /></label><label class="flex items-center gap-3 py-1 text-[13.5px]"><span class="flex-1">Remove the background</span><Switch v-model="recipe.cut" :disabled="running" aria-label="Remove the background" /></label></section>
          <section>
            <h3 class="mb-2" :class="SECTION_LABEL">Where to put them</h3>
            <SegmentedControl :model-value="where" :options="WHERES" :disabled="running" aria-label="Where to put them" data-testid="where" @update:model-value="pickWhere" />
            <p class="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{{ where === "beside" ? "The originals stay where they are." : where === "instead" ? "The originals go to the trash." : folder }}</p>
            <label v-if="where === 'instead' && inSites && recipe.format !== 'same'" class="mt-2 flex items-center gap-3 text-[13px]"><span class="flex-1">Change their name in the code too</span><Switch v-model="follow" :disabled="running" aria-label="Change their name in the code too" data-testid="follow" /></label>
            <InfoBanner v-if="uploads" variant="warning" class="mt-3">Some are uploads of WordPress, which keeps their names in the database. Choose "Same" for those, or their pages lose them.</InfoBanner>
          </section>
        </div>
        <div class="shrink-0 border-t px-5 py-4">
          <p v-if="ended" class="mb-3 text-[13.5px]" data-testid="total" aria-live="polite"><span class="font-display text-xl font-semibold">{{ bytes(after) }}</span> <span class="text-muted-foreground">from {{ bytes(before) }}. {{ compared(before, after) }}</span></p>
          <template v-if="running"><p class="mb-2 text-[13px] text-muted-foreground" aria-live="polite">{{ finished }} of {{ batch.length }}</p><div class="mb-3 h-1 bg-input"><div class="h-full bg-live transition-[width]" :style="{ width: `${(finished / batch.length) * 100}%` }" /></div><Button variant="outline" class="w-full" @click="halt"><CircleStop />Stop after this one</Button></template>
          <Button v-else-if="ended" variant="outline" class="w-full" data-testid="again" @click="clear"><Plus />Others</Button>
          <Button v-else class="w-full" data-testid="run" @click="run"><Shrink />Make {{ batch.length === 1 ? "it" : `all ${batch.length}` }} lighter, {{ bytes(total) }}</Button>
        </div>
      </aside>
    </div>
    <div v-if="over" class="pointer-events-none absolute inset-0 z-20 grid place-items-center border-4 border-live bg-background/80 font-display text-xl font-semibold">Drop them to add them</div>
  </div>
</template>
