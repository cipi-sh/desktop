<script setup lang="ts">
import { Check, ClipboardCopy, Save } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { replaceInFiles, searchFiles } from "@/areas/site/api";
import { useSites } from "@/areas/toolbox/lib/useSites";
import { bytes as human } from "@/areas/toolbox/lib/words";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";
import { SECTION_LABEL } from "@/components/ui/styles";
import { pickSaveFile, type IpcError } from "@/ipc/client";
import { copyWithToast } from "@/lib/toastActions";

import { isSeeThrough, type Pixels } from "../lib/edit";
import { addressOf, baseOf, compared, copiesFor, formatInfo, formatOf, FORMATS, isUpload, lookFor, renamed, tagOf, type Format } from "../lib/files";
import { sizeOf } from "../lib/geometry";
import { open as openLayer, pixelsOf } from "../render";
import { make, outputSize, save, useAssets, useImages, type Picture } from "../store";
import Slider from "./Slider.vue";

/** What kind of file, how small, and where. What it costs is seen at once. */
const props = defineProps<{ picture: Picture }>();
const emit = defineEmits<{ file: [pixels: Pixels | null] }>();
const { beat } = useImages();
const { look } = useAssets();
const { sites } = useSites();

const place = computed(() => props.picture.place);
const own = computed<Format>(() => formatOf(props.picture.name) ?? "webp");
const format = ref<Format>("webp");
const quality = ref(82);
const width = ref(0);
const target = ref("");
const copies = ref(false);
const swap = ref(false);

const edit = computed(() => {
  void beat.value;
  return props.picture.edit;
});
const full = computed(() => sizeOf(props.picture.whole.size, edit.value));
const out = computed(() => outputSize(props.picture, width.value || full.value.width));
const WIDTHS = [1920, 1280, 640];
const smallerOnes = computed(() => WIDTHS.filter((w) => w < full.value.width));
const extra = computed(() => (format.value === "ico" ? [] : copiesFor(out.value.width)));

function take(next: Format): void {
  if (formatInfo(next).quality !== formatInfo(format.value).quality) quality.value = formatInfo(next).quality;
  format.value = next;
  target.value = renamed(target.value, next);
}
function begin(): void {
  // The same kind of file, unless it would lose what was made transparent.
  format.value = own.value === "jpeg" && isSeeThrough(edit.value) ? "webp" : own.value;
  quality.value = formatInfo(format.value).quality;
  width.value = 0;
  target.value = renamed(place.value?.path ?? props.picture.name, format.value);
  [copies.value, swap.value] = [false, false];
  done.value = null;
}

// ── what it weighs ──
const result = ref<Uint8Array | null>(null);
const working = ref(false);
const problem = ref("");
let turn = 0;
let later: ReturnType<typeof setTimeout> | undefined;
function work(): void {
  clearTimeout(later);
  const mine = ++turn;
  working.value = true;
  later = setTimeout(async () => {
    try {
      const [made] = await make(props.picture.whole, edit.value, { format: format.value, quality: quality.value, width: out.value.width }, [out.value.width]);
      if (mine !== turn) return;
      result.value = made ?? null;
      problem.value = "";
      // What the quality costs is seen where the computer reads this kind of file.
      const seen = format.value === "ico" || !made ? null : await openLayer(made, `a.${formatInfo(format.value).extension}`).then((l) => pixelsOf(l.canvas), () => null);
      if (mine === turn) emit("file", seen);
    } catch (e) {
      if (mine !== turn) return;
      result.value = null;
      problem.value = (e as Error).message;
    }
    if (mine === turn) working.value = false;
  }, 300);
}
watch([format, quality, () => out.value.width, edit], work);
watch(() => props.picture.id, () => (begin(), work()));

// ── who uses it ──
const users = ref<string[] | null>(null);
async function whoUses(): Promise<void> {
  users.value = null;
  const { site, path } = place.value ?? {};
  if (!site || !path) return;
  users.value = await searchFiles(site, { text: lookFor(path), case: true }).then((r) => r.files.map((f) => f.path), () => null);
}
const same = computed(() => !!place.value && target.value === place.value.path);
const other = computed(() => !!place.value && formatOf(target.value) !== formatOf(place.value.path));

onMounted(() => {
  begin();
  work();
  void whoUses();
});
watch(() => props.picture.place, whoUses);
onBeforeUnmount(() => {
  clearTimeout(later);
  turn++;
  emit("file", null);
});

// ── saving ──
const saving = ref(false);
const done = ref<{ path: string; tag: string; address: string } | null>(null);
const failed = ref("");
const entry = computed(() => sites.value.find((s) => s.name === place.value?.site) ?? null);
function tagFor(path: string, widths: readonly number[]): { tag: string; address: string } {
  const at = (p: string): string => (place.value?.site ? addressOf(p, entry.value?.framework ?? null, entry.value?.web_subpath ?? "").text : baseOf(p));
  return { address: at(path), tag: tagOf(at(path), out.value, widths.map((w) => ({ src: at(renamed(path, null, `-${w}`)), width: w }))) };
}
async function store(): Promise<void> {
  failed.value = "";
  let to = target.value.trim();
  if (!place.value) {
    const chosen = await pickSaveFile(to);
    if (!chosen) return;
    to = renamed(chosen, format.value);
  }
  if (!to) return void (failed.value = "Give it a name.");
  if (formatOf(to) !== format.value) to = renamed(to, format.value);
  saving.value = true;
  const site = place.value?.site ?? null;
  const widths = copies.value ? extra.value : [];
  try {
    const files = await make(props.picture.whole, edit.value, { format: format.value, quality: quality.value, width: out.value.width }, [out.value.width, ...widths]);
    const replaces = place.value && (same.value || swap.value) ? place.value : null;
    await save({ site, path: to }, files[0]!, replaces);
    for (const [i, w] of widths.entries()) await save({ site, path: renamed(to, null, `-${w}`) }, files[i + 1]!, null).catch((e: IpcError) => {
      // Those of last time are ours to write again.
      if (e.code !== "exists") throw e;
    });
    if (swap.value && !same.value && site && users.value?.length) await replaceInFiles(site, { text: lookFor(place.value!.path), case: true }, lookFor(to), users.value);
    // What took the place of the original is the original from now on.
    if (replaces || !place.value) [props.picture.place, props.picture.name] = [{ site, path: to }, baseOf(to)];
    props.picture.saved = edit.value;
    [target.value, swap.value] = [to, false];
    done.value = { path: to, ...tagFor(to, widths) };
    if (site) void look(site).catch(() => {});
  } catch (e) {
    failed.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
watch([format, quality, width, target, copies, swap, edit], () => (done.value = null), { flush: "sync" });
defineExpose({ store });
</script>

<template>
  <div class="flex flex-col gap-6">
    <section class="border bg-background px-4 py-3" aria-live="polite">
      <p class="flex items-baseline gap-2"><span class="font-display text-[26px] font-semibold leading-none" :class="working && 'opacity-40'" data-testid="weight">{{ result ? human(result.length) : "–" }}</span><Spinner v-if="working" class="size-4 self-center text-brand" /></p>
      <p class="mt-1 text-[13px] text-muted-foreground">{{ result ? `${compared(picture.weight, result.length)}${picture.weight ? `. It was ${human(picture.weight)}` : ""}` : problem || "Working it out" }}</p>
    </section>

    <section>
      <h3 class="mb-2" :class="SECTION_LABEL">Kind of file</h3>
      <ul class="divide-y border" role="radiogroup" aria-label="Kind of file"><li v-for="f in FORMATS" :key="f.id"><button type="button" role="radio" class="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent/50 aria-checked:bg-selected" :aria-checked="format === f.id" :data-testid="`format-${f.id}`" @click="take(f.id)"><span class="w-11 shrink-0 font-mono text-[12.5px] font-semibold">{{ f.name }}</span><span class="min-w-0 flex-1 text-[12.5px] leading-tight text-muted-foreground">{{ f.text }}</span><Check v-if="format === f.id" class="size-4 text-brand" /></button></li></ul>
      <InfoBanner v-if="format === 'jpeg' && isSeeThrough(edit)" variant="warning" class="mt-2">A JPEG has nothing transparent: it becomes white.</InfoBanner>
      <Slider v-if="format !== 'ico'" class="mt-3" label="Quality" :min="10" :rest="formatInfo(format).quality" :model-value="quality" @update:model-value="quality = $event" />
      <p v-if="quality === 100 && (format === 'png' || format === 'webp')" class="text-[12.5px] text-muted-foreground">Every pixel as it is.</p>
    </section>

    <section v-if="format !== 'ico'">
      <h3 class="mb-2" :class="SECTION_LABEL">Size</h3>
      <div class="flex items-center gap-2 font-mono text-[13px]"><Input class="h-8 w-20 text-right" type="number" :model-value="String(out.width)" aria-label="Width" data-testid="width" @change="width = Math.min(16383, Math.max(1, Math.round(Number(($event.target as HTMLInputElement).value) || full.width)))" /><span class="text-faint">×</span><Input class="h-8 w-20 text-right" type="number" :model-value="String(out.height)" aria-label="Height" @change="width = Math.max(1, Math.round(((Number(($event.target as HTMLInputElement).value) || full.height) * full.width) / full.height))" /></div>
      <div class="mt-2 flex flex-wrap gap-1.5"><button v-for="w in [full.width, ...smallerOnes]" :key="w" type="button" class="border px-2 py-1 font-mono text-[12px] hover:bg-accent/60 aria-pressed:border-live aria-pressed:bg-selected" :aria-pressed="out.width === w" @click="width = w">{{ w === full.width ? "All of it" : w }}</button></div>
      <p v-if="out.width > full.width" class="mt-2 text-[12.5px] text-warning">Larger than it is: it will not be sharper.</p>
      <label v-if="extra.length" class="mt-3 flex items-center gap-3 text-[13px]"><span class="min-w-0 flex-1">Smaller copies for phones<span class="block font-mono text-[12px] text-muted-foreground">{{ extra.map((w) => `${w}w`).join(", ") }}</span></span><Switch v-model="copies" aria-label="Smaller copies for phones" data-testid="copies" /></label>
    </section>

    <section v-if="place">
      <h3 class="mb-2" :class="SECTION_LABEL">Where</h3>
      <Input v-model="target" class="h-8 w-full font-mono text-[12.5px]" aria-label="Name of the file" data-testid="target" />
      <p v-if="same" class="mt-2 text-[12.5px] text-muted-foreground">In the place of the original, which goes to the trash.</p>
      <label v-else class="mt-2 flex items-start gap-3 text-[13px]"><span class="min-w-0 flex-1">Use it in place of {{ baseOf(place.path) }}<span class="block text-[12.5px] text-muted-foreground">{{ !place.site ? "The original goes to the trash." : users?.length ? `${users.length === 1 ? "1 file names it: it is" : `${users.length} files name it: they are`} changed, and the original goes to the trash.` : "No file of the code names it. The original goes to the trash." }}</span></span><Switch v-model="swap" aria-label="Use it in place of the original" data-testid="swap" /></label>
      <details v-if="users?.length && !same" class="mt-1 text-[12px] text-muted-foreground"><summary class="cursor-pointer">Which ones</summary><ul class="mt-1 font-mono"><li v-for="u in users" :key="u" class="truncate" :title="u">{{ u }}</li></ul></details>
      <InfoBanner v-if="place.site && isUpload(place.path) && other && (swap || same)" variant="warning" class="mt-2">WordPress keeps the name of its uploads in the database. Save it as the same kind of file, or upload it again.</InfoBanner>
    </section>

    <section class="sticky bottom-0 -mx-5 -mb-5 border-t bg-card px-5 py-4">
      <InfoBanner v-if="failed" variant="destructive" class="mb-3">{{ failed }}</InfoBanner>
      <template v-if="done">
        <p class="mb-2 flex items-center gap-2 text-[13.5px] font-medium" data-testid="saved"><Check class="size-4 text-success" /><span class="min-w-0 truncate">Saved as {{ baseOf(done.path) }}</span></p>
        <div class="flex gap-2"><Button variant="outline" size="sm" class="flex-1" :title="done.tag" data-testid="copy-tag" @click="copyWithToast(done.tag, { title: 'The tag is copied' })"><ClipboardCopy />Copy the tag</Button><Button variant="outline" size="sm" class="flex-1" :title="done.address" @click="copyWithToast(done.address, { title: 'The address is copied' })"><ClipboardCopy />Copy the address</Button></div>
      </template>
      <Button v-else class="w-full" :disabled="saving || !!problem" data-testid="save" @click="store"><Spinner v-if="saving" class="size-4" /><Save v-else />{{ !place ? "Save as…" : same ? "Replace the original" : "Save" }}</Button>
    </section>
  </div>
</template>
