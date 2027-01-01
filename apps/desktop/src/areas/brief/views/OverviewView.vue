<script setup lang="ts">
import { FileText, FolderGit2, MessageCircleQuestion, Paperclip, PenTool, Plus, Sparkles } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";

import { usePaste } from "@/areas/images/useDrop";
import { putBytes, readBytes, readFile } from "@/areas/site/api";
import Button from "@/components/ui/Button.vue";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";
import { humaniseAgo } from "@/lib/utils";

import { FOLDER } from "../api";
import { together } from "../draw/mermaid";
import { readDrawing } from "../draw/model";
import { asPicture } from "../draw/paint";
import { answer, asked, isBlank, readPage, writePage } from "../lib/brief";
import { documentsOf, drawingsOf, fileOf, freeName, gist, notesOf, sizeIn } from "../lib/files";
import { FLOWS } from "../lib/guide";
import { INTERVIEW, intoWork, SKETCH } from "../lib/prompts";
import { ask, whoAnswers } from "../assistant";
import { useBriefs } from "../store";
import GrowingText from "../ui/GrowingText.vue";
import WorkBar from "../ui/WorkBar.vue";
import { useMakers } from "../useMakers";
import type { Project } from "../useProjects";
import { countOf, saidCounts } from "@/areas/tasks/lib/task";

/** The whole brief on a page: what it should be, and everything put with it. */
const props = defineProps<{ project: Project }>();
const emit = defineEmits<{ open: [path: string, fresh?: boolean]; board: [] }>();

const toast = useToast();
const { patch, look, tellFlow } = useBriefs();
const { note, drawing, files } = useMakers(() => props.project);
const pieces = computed(() => props.project.brief?.pieces ?? []);
const flow = computed(() => props.project.brief?.flow ?? null);

// ── the page of questions ──
const text = computed(() => pieces.value.find((p) => p.path === "BRIEF.md")?.text ?? "");
const page = computed(() => readPage(text.value));
/** What is being typed wins over what is on the disk, until it is there. */
const typed = reactive<Record<string, string | undefined>>({});
const TITLE = "\u0000title";
const timers = new Map<string, ReturnType<typeof setTimeout>>();
function type(key: string, now: string): void {
  typed[key] = now;
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => void keep(key), 900));
}
async function keep(key: string): Promise<void> {
  clearTimeout(timers.get(key));
  const mine = typed[key];
  if (mine === undefined) return;
  await toastOnError("Couldn't save it", async () => {
    await patch(props.project.id, "BRIEF.md", (now) => {
      const was = readPage(now);
      return writePage(key === TITLE ? { ...was, title: mine.replace(/\s+/g, " ") } : answer(was, key, mine));
    });
    // What was typed meanwhile stays.
    if (typed[key] === mine) delete typed[key];
  });
}
const keepAll = (): void => void Object.keys(typed).forEach((key) => void keep(key));
onBeforeUnmount(keepAll);
const questions = computed(() => asked(page.value).map((q) => ({ ...q, text: typed[q.heading] ?? q.text })));
const title = computed(() => typed[TITLE] ?? page.value.title);
const blank = computed(() => isBlank(page.value) && !notes.value.length && !documents.value.length);

// ── what is with it ──
const notes = computed(() => notesOf(pieces.value));
const drawings = computed(() => drawingsOf(pieces.value));
const documents = computed(() => documentsOf(pieces.value));
const MOST = 6;
const everything = ref(false);

const thought = ref("");
async function think(): Promise<void> {
  const said = thought.value.trim();
  if (!said) return;
  if (await note(said)) thought.value = "";
}
const newDrawing = async (): Promise<void> => {
  const path = await drawing();
  if (path) emit("open", path, true);
};
usePaste(async (bytes, name) => {
  const ending = /\.\w+$/.exec(name)?.[0] ?? ".png";
  const to = `documents/${freeName(`pasted-${new Date().toISOString().slice(0, 10)}`, documents.value.map((d) => fileOf(d.path)), ending)}`;
  await toastOnError("Couldn't keep the picture", async () => {
    await files([]);
    await putBytes(props.project.id, `${FOLDER}/${to}`, bytes);
    await look([props.project.id]);
    toast.success("Kept the picture with the documents");
  });
});

// ── small pictures of the drawings ──
/** The picture that was kept, or a new one when the words say something newer:
 *  an assistant changes only those. */
async function drawn(d: (typeof drawings.value)[number]): Promise<Uint8Array | null> {
  const kept = pieces.value.find((p) => p.path === d.picture);
  // It is written a moment after the rest.
  if (kept && kept.changed > d.changed - 5000) return readBytes(props.project.id, `${FOLDER}/${kept.path}`);
  const source = pieces.value.some((p) => p.path === `${d.path}.json`) ? (await readFile(props.project.id, `${FOLDER}/${d.path}.json`)).text : null;
  const drawing = together(d.text, readDrawing(source));
  return drawing ? asPicture(drawing) : null;
}
const pictures = reactive<Record<string, { url: string; changed: number } | undefined>>({});
watch(
  drawings,
  (now) => {
    for (const d of now) {
      if (pictures[d.path]?.changed === d.changed) continue;
      void drawn(d).then((bytes) => {
        if (!bytes) return;
        if (pictures[d.path]) URL.revokeObjectURL(pictures[d.path]!.url);
        pictures[d.path] = { changed: d.changed, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" })) };
      }).catch(() => {});
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => Object.values(pictures).forEach((p) => p && URL.revokeObjectURL(p.url)));

// ── the assistant ──
const counts = computed(() => countOf(props.project.work));
const before = async (): Promise<void> => void (await Promise.all(Object.keys(typed).map(keep)));
const interview = async (): Promise<void> => void (await before(), await ask(props.project, INTERVIEW));
const sketch = async (): Promise<void> => void (await before(), await ask(props.project, SKETCH));
async function makeWork(): Promise<void> {
  await before();
  await toastOnError("Couldn't start", async () => {
    await tellFlow(props.project.id);
    await ask(props.project, intoWork(flow.value, await whoAnswers(props.project), props.project.tasks.length));
  });
}

// ── one column or two ──
const host = ref<HTMLElement | null>(null);
const wide = ref(true);
const watcher = new ResizeObserver(([e]) => (wide.value = e!.contentRect.width > 800));
onMounted(() => watcher.observe(host.value!));
onBeforeUnmount(() => watcher.disconnect());
const HEAD = "mb-2.5 flex h-7 items-center gap-2";
</script>

<template>
  <div ref="host" class="scrollbar-slim h-full overflow-y-auto" data-testid="brief-overview">
    <div class="mx-auto max-w-[1180px] px-7 pb-20 pt-6">
      <GrowingText one-line label="Title" :model-value="title" placeholder="Title" class="bg-transparent text-[27px] font-bold leading-tight" @update:model-value="type(TITLE, $event)" @done="keep(TITLE)" />

      <section class="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 border bg-card px-5 py-4" data-testid="brief-work">
        <template v-if="counts.all">
          <div class="min-w-[220px] flex-1"><p class="mb-2 text-[14px] font-semibold">{{ saidCounts(counts) }}</p><WorkBar :work="project.work" /></div>
          <Button size="sm" @click="emit('board')">Open the tasks</Button>
          <Button size="sm" variant="outline" @click="makeWork"><Sparkles />{{ flow ? "Bring it up to date" : "Add what is missing" }}</Button>
        </template>
        <template v-else>
          <p class="min-w-[220px] flex-1 text-[14px] leading-relaxed"><b class="font-semibold">{{ flow ? `Hand it to ${FLOWS[flow.kind].name}` : "From here to the work" }}.</b> <span class="text-muted-foreground">{{ flow ? "It makes the product requirements and the stories from this brief." : "The assistant reads all of this and writes the tasks, in order." }}</span></p>
          <Button size="sm" :disabled="blank" :title="blank ? 'Write something first' : undefined" data-testid="make-tasks" @click="makeWork"><Sparkles />{{ flow ? "Start the inception" : "Make the tasks" }}</Button>
          <Button size="sm" variant="ghost" @click="emit('board')">Write them myself</Button>
        </template>
      </section>

      <div class="mt-8 grid gap-x-10 gap-y-9" :class="wide && 'grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]'">
        <section aria-label="The brief">
          <div :class="HEAD"><h2 class="flex-1 text-[15px] font-semibold">The brief</h2><Button size="sm" variant="ghost" class="h-7 text-brand" data-testid="brief-interview" @click="interview"><MessageCircleQuestion />Ask me the questions</Button></div>
          <div class="divide-y border bg-card">
            <div v-for="q in questions" :key="q.heading" class="px-5 py-4 focus-within:bg-accent/25">
              <p class="text-[13px] font-semibold">{{ q.ask }}</p>
              <GrowingText :label="q.ask" :model-value="q.text" :placeholder="q.hint" class="mt-1 bg-transparent text-[14.5px] leading-[1.65]" :data-testid="`brief-${q.heading.toLowerCase().replace(/ /g, '-')}`" @update:model-value="type(q.heading, $event)" @done="keep(q.heading)" />
            </div>
          </div>
        </section>

        <div class="space-y-9">
          <section aria-label="Thoughts">
            <div :class="HEAD"><h2 class="flex-1 text-[15px] font-semibold">Thoughts</h2></div>
            <div class="border bg-card">
              <GrowingText v-model="thought" one-line label="A thought" placeholder="What comes to your mind? Enter keeps it." class="bg-transparent px-4 py-3 text-[14px] leading-relaxed" data-testid="thought" @enter="think" />
              <button v-for="n in notes.slice(0, everything ? undefined : MOST)" :key="n.path" type="button" class="block w-full border-t px-4 py-2.5 text-left hover:bg-accent/50" @click="emit('open', n.path)">
                <span class="flex items-baseline gap-3"><span class="min-w-0 flex-1 truncate text-[13.5px] font-medium">{{ n.title }}</span><span class="shrink-0 text-xs text-faint">{{ humaniseAgo(n.changed / 1000) }}</span></span>
                <span v-if="gist(n.text)" class="mt-0.5 line-clamp-2 block text-[12.5px] leading-relaxed text-muted-foreground">{{ gist(n.text) }}</span>
              </button>
              <button v-if="notes.length > MOST && !everything" type="button" class="block w-full border-t px-4 py-2 text-left text-[13px] text-brand hover:underline" @click="everything = true">All {{ notes.length }} thoughts</button>
            </div>
          </section>

          <section aria-label="Drawings">
            <div :class="HEAD"><h2 class="flex-1 text-[15px] font-semibold">Drawings</h2><Button v-if="!blank" size="sm" variant="ghost" class="h-7 text-brand" @click="sketch"><Sparkles />Draw how it works</Button></div>
            <div class="grid grid-cols-2 gap-3">
              <button v-for="d in drawings" :key="d.path" type="button" class="group border bg-card text-left hover:border-brand" data-testid="brief-drawing-card" @click="emit('open', d.path)">
                <span class="grid h-[104px] place-items-center overflow-hidden border-b bg-[#f7f8f5]"><img v-if="pictures[d.path]" :src="pictures[d.path]!.url" alt="" class="size-full object-contain p-1.5" /><PenTool v-else class="size-5 text-[#9aa49d]" /></span>
                <span class="block truncate px-3 py-2 text-[13px] font-medium">{{ d.title }}</span>
              </button>
              <button type="button" class="flex min-h-[104px] flex-col items-center justify-center gap-2 border border-dashed text-[13px] text-muted-foreground hover:border-brand hover:text-foreground" data-testid="new-drawing" @click="newDrawing"><Plus class="size-4" />New drawing</button>
            </div>
          </section>

          <section aria-label="Documents">
            <div :class="HEAD"><h2 class="flex-1 text-[15px] font-semibold">Documents</h2><Button size="sm" variant="ghost" class="h-7 text-brand" data-testid="add-files" @click="files()"><Paperclip />Add files</Button></div>
            <div class="border bg-card">
              <button v-for="(d, i) in documents" :key="d.path" type="button" class="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-accent/50" :class="i > 0 && 'border-t'" @click="emit('open', d.path)"><FileText class="size-4 shrink-0 text-faint" /><span class="min-w-0 flex-1 truncate text-[13.5px]">{{ d.title }}</span><span class="shrink-0 text-xs text-faint">{{ sizeIn(d.size) }}</span></button>
              <p v-if="!documents.length" class="px-4 py-3.5 text-[13px] leading-relaxed text-muted-foreground">Offers, texts, exports, screenshots: drop them anywhere on this page, or paste a picture.</p>
            </div>
          </section>

          <p class="flex items-start gap-2 text-[12.5px] leading-relaxed text-muted-foreground"><FolderGit2 class="mt-0.5 size-3.5 shrink-0" /><span>Plain files in <code>.brief</code>, in the folder of {{ project.loose ? "this brief" : "the project" }}. Claude Code, Codex and Cursor read them from there, in Cipi and out of it.</span></p>
        </div>
      </div>
    </div>
  </div>
</template>
