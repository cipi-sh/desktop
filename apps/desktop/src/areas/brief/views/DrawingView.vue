<script setup lang="ts">
import { Copy, Ellipsis, Image as ImageIcon } from "lucide-vue-next";
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";

import { putBytes } from "@/areas/site/api";
import Markdown from "@/components/markdown/Markdown.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";
import { copyWithToast } from "@/lib/toastActions";

import { FOLDER } from "../api";
import DrawCanvas from "../draw/DrawCanvas.vue";
import { inText, together, toMermaid } from "../draw/mermaid";
import { readDrawing, writeDrawing, type Drawing } from "../draw/model";
import { asPicture } from "../draw/paint";
import { nameOf, titled, withTitle } from "../lib/files";
import { useBriefs } from "../store";
import ConflictBar from "../ui/ConflictBar.vue";
import { useText } from "../useText";

/** A drawing. Its words are for who reads, and for the assistants: whatever
 *  they change there is drawn here. */
const props = defineProps<{ site: string; path: string }>();

const toast = useToast();
const { briefs, piece, look } = useBriefs();
const canvas = ref<InstanceType<typeof DrawCanvas> | null>(null);
// Before the files are written for the last time.
onBeforeUnmount(() => canvas.value?.finish());
const words = useText(props.site, `${props.path}.md`, { create: withTitle(nameOf(props.path), "") });
const source = useText(props.site, `${props.path}.json`, { create: "" });

const drawing = shallowRef<Drawing | null>(null);
const other = ref(false);
/** What the words said last, by our hand or by another. */
let said = "";
watch(
  () => [words.state.value, source.state.value, words.text.value] as const,
  ([a, b, text]) => {
    if (a !== "ready" || b !== "ready" || (drawing.value && text === said)) return;
    said = text;
    const next = together(text, drawing.value ?? readDrawing(source.text.value));
    other.value = !next;
    if (next && next !== drawing.value) {
      const first = !drawing.value;
      drawing.value = next;
      // Changed by an assistant: where things are, and the picture, follow.
      if (!first || !source.text.value || writeDrawing(next) !== source.text.value) draw(next, !!next.shapes.length);
    }
  },
  { immediate: true },
);

let timer: ReturnType<typeof setTimeout> | undefined;
let pending: Drawing | null = null;
function draw(next: Drawing, paint = true): void {
  drawing.value = next;
  said = inText(words.text.value, next);
  words.text.value = said;
  source.text.value = writeDrawing(next);
  if (!paint) return;
  pending = next;
  clearTimeout(timer);
  timer = setTimeout(() => void picture(), 1500);
}
async function picture(): Promise<void> {
  clearTimeout(timer);
  const now = pending;
  pending = null;
  if (!now) return;
  const bytes = await asPicture(now).catch(() => null);
  if (!bytes) return;
  await putBytes(props.site, `${FOLDER}/${props.path}.png`, bytes, true).then(() => look([props.site])).catch(() => {});
}
onBeforeUnmount(() => void picture());

const title = computed({ get: () => titled(words.text.value).title, set: (now) => void (words.text.value = said = withTitle(now, titled(words.text.value).body)) });
const conflict = computed(() => words.conflict.value || source.conflict.value);
async function theirs(): Promise<void> {
  drawing.value = null;
  await Promise.all([source.takeTheirs(), words.takeTheirs()]);
}
const mine = (): void => void Promise.all([words.keepMine(), source.keepMine()]);
const error = computed(() => words.error.value || source.error.value);

async function copyPicture(): Promise<void> {
  const bytes = drawing.value && (await asPicture(drawing.value));
  if (!bytes) return;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes as BlobPart], { type: "image/png" }) })]);
    toast.success("Copied the picture");
  } catch {
    toast.error("Couldn't copy the picture", "It is in the drawings folder of the brief, as a PNG.");
  }
}
const copyWords = (): void => void (drawing.value && copyWithToast(toMermaid(drawing.value), { title: "Copied as Mermaid", detail: "GitHub, GitLab and Notion draw it." }));
const gone = computed(() => words.state.value === "gone" || (briefs[props.site]?.there === true && words.saved.value && !piece(props.site, `${props.path}.md`) && !piece(props.site, `${props.path}.json`)));
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="brief-drawing">
    <ConflictBar v-if="conflict" what="drawing" @theirs="theirs" @mine="mine" />
    <EmptyState v-if="gone" page title="This drawing is not here any more" :description="words.error.value"><slot name="back" /></EmptyState>
    <template v-else>
      <div class="flex h-11 shrink-0 items-center gap-3 border-b bg-background pl-5 pr-3">
        <input v-model="title" class="h-8 min-w-0 flex-1 truncate bg-transparent text-[15px] font-semibold outline-none" placeholder="Name of the drawing" aria-label="Name of the drawing" spellcheck="false" />
        <span class="shrink-0 text-xs" :class="error ? 'text-destructive' : 'text-faint'">{{ error || (words.saved.value && source.saved.value ? "Saved" : "Saving…") }}</span>
        <DropdownMenu v-if="drawing">
          <DropdownMenuTrigger as-child><Button variant="ghost" size="icon" class="size-8" aria-label="More" title="More"><Ellipsis /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end"><DropdownMenuItem class="text-[13px]" @select="copyPicture"><ImageIcon class="size-3.5" />Copy as a picture</DropdownMenuItem><DropdownMenuItem class="text-[13px]" @select="copyWords"><Copy class="size-3.5" />Copy as Mermaid</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
        <slot name="actions" />
      </div>
      <DrawCanvas v-if="drawing" ref="canvas" class="flex-1" :drawing="drawing" @change="draw($event)" />
      <div v-else-if="other" class="scrollbar-slim min-h-0 flex-1 overflow-y-auto bg-card"><div class="mx-auto max-w-[760px] px-8 py-7"><p class="mb-4 border-l-2 border-l-live bg-muted px-3 py-2 text-[13px]">This diagram is not a flowchart, so it is shown as it is written. It draws by itself on GitHub.</p><Markdown :text="words.text.value" /></div></div>
      <div v-else class="flex-1" />
    </template>
  </div>
</template>
