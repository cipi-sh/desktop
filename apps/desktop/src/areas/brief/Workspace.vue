<script setup lang="ts">
import { ArrowLeft, CircleCheckBig, Ellipsis, GitBranch, Lightbulb, MessagesSquare, Sparkles, Trash2, Upload } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import { useDrop } from "@/areas/images/useDrop";
import { newTask, writeTask } from "@/areas/tasks/lib/task";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";

import { briefInGit, keepBriefPrivate, type Kept } from "./api";
import { paneShown } from "./assistant";
import { FLOWS } from "./lib/guide";
import { titled } from "./lib/files";
import { INTERVIEW, intoWork, SKETCH } from "./lib/prompts";
import { useBriefs } from "./store";
import AssistantPane from "./ui/AssistantPane.vue";
import StartPane from "./ui/StartPane.vue";
import { useMakers } from "./useMakers";
import type { Project } from "./useProjects";
import DocumentView from "./views/DocumentView.vue";
import DrawingView from "./views/DrawingView.vue";
import NoteView from "./views/NoteView.vue";
import OverviewView from "./views/OverviewView.vue";

/** The brief of a project, and the assistant beside it. */
const props = defineProps<{ project: Project; item: string | null }>();
const emit = defineEmits<{ open: [item: string | null]; board: [task?: string]; gone: [] }>();

const toast = useToast();
const { piece, put, trash, tellFlow, tellAssistants, isTold } = useBriefs();
const { files } = useMakers(() => props.project);
const kind = computed(() => (props.item ? props.item.split("/")[0] : null));
/** `drawings/flow.md`, as an assistant says it, is the drawing. */
function open(path: string): void {
  if (path.startsWith("tasks/")) emit("board", path);
  else if (/^drawings\//.test(path)) emit("open", path.replace(/\.(md|json|png)$/, ""));
  else if (/^(notes|documents)\//.test(path)) emit("open", path);
  else emit("open", null);
}
const fresh = ref(false);
function go(path: string, isNew = false): void {
  fresh.value = isNew;
  emit("open", path);
}

const { over } = useDrop((paths) => {
  if (props.project.brief?.there) void files(paths);
});

async function asTask(): Promise<void> {
  const note = piece(props.project.id, props.item ?? "");
  if (!note?.text) return;
  const { title, body } = titled(note.text);
  const task = newTask(props.project.tasks, title || "Untitled", { text: body.trim(), from: [note.path] });
  await toastOnError("Couldn't make the task", async () => {
    await put(props.project.id, task.path, writeTask(task));
    toast.success("Added to the backlog", task.title, 6000, { label: "Open it", run: () => emit("board", task.path) });
  });
}

const going = ref(false);
async function remove(): Promise<void> {
  const item = props.item;
  if (!item) return;
  const paths = kind.value === "drawings" ? ["md", "json", "png"].map((e) => `${item}.${e}`).filter((p) => piece(props.project.id, p)) : [item];
  emit("open", null);
  await toastOnError("Couldn't delete it", () => trash(props.project.id, paths));
}

// ── Git, and who knows ──
const git = ref<Kept>("nowhere");
const told = ref(false);
const learn = async (): Promise<void> => {
  const id = props.project.id;
  [git.value, told.value] = await Promise.all([briefInGit(id).catch((): Kept => "nowhere"), isTold(id)]);
};
watch(() => [props.project.id, props.project.brief?.there] as const, ([, there]) => there && !props.project.loose && void learn(), { immediate: true });
const share = (): void => void toastOnError("Couldn't change it", async () => {
  git.value = await keepBriefPrivate(props.project.id, git.value === "shared");
  toast.success(git.value === "private" ? "Git leaves the brief alone now" : "The brief can be committed now", git.value === "private" ? "What was committed before stays in the history." : undefined);
});
const tell = (): void => void toastOnError("Couldn't change it", async () => {
  await tellAssistants(props.project.id, !told.value);
  await learn();
  toast.success(told.value ? "AGENTS.md and CLAUDE.md point to the brief" : "AGENTS.md and CLAUDE.md say nothing of the brief any more");
});
const flow = computed(() => props.project.brief?.flow ?? null);

const starters = computed(() => [
  { name: "Ask me the questions", text: INTERVIEW },
  { name: flow.value ? `Hand it to ${FLOWS[flow.value.kind].name}` : "Make the tasks", text: intoWork(flow.value, "claude", props.project.tasks.length) },
  { name: "Draw how it works", text: SKETCH },
  { name: "What is missing or contradicts itself?", text: "Read `.brief/README.md`, then the whole brief. Tell me what is missing, what contradicts itself and what you would leave out, the most important first. Change nothing." },
]);
defineExpose({ files });
const ACTION = "h-8 text-[13px]";
</script>

<template>
  <div class="relative flex h-full min-h-0" data-testid="brief-workspace">
    <div class="flex min-w-0 flex-1 flex-col">
      <div v-if="!project.brief" class="flex flex-1 items-center justify-center"><Spinner class="size-5 text-muted-foreground" /></div>
      <StartPane v-else-if="!project.brief.pieces.some((p) => p.path === 'BRIEF.md')" :project="project" class="flex-1" />
      <template v-else>
        <div class="flex h-10 shrink-0 items-center gap-1 border-b bg-background px-3">
          <Button v-if="item" variant="ghost" size="sm" :class="ACTION" data-testid="brief-back" @click="emit('open', null)"><ArrowLeft />The brief</Button>
          <span v-else class="flex items-center gap-2 pl-3 text-[13px] text-muted-foreground"><Lightbulb class="size-3.5 text-brand" />{{ project.loose ? "Not a project yet" : git === "private" ? "Only on this computer" : git === "shared" ? "Shared with the code" : "On this computer" }}</span>
          <span class="flex-1" />
          <button v-if="flow && !flow.told" type="button" class="mr-2 text-[13px] text-brand hover:underline" @click="toastOnError('Couldn\'t tell it', () => tellFlow(project.id))">Tell {{ FLOWS[flow.kind].name }} where the brief is</button>
          <slot name="bar" />
          <DropdownMenu v-if="!item && !project.loose">
            <DropdownMenuTrigger as-child><Button variant="ghost" size="icon" class="size-8" aria-label="Sharing" title="Sharing"><Ellipsis /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-72">
              <DropdownMenuItem v-if="git !== 'nowhere'" class="text-[13px]" @select="share"><GitBranch class="size-3.5" />{{ git === "shared" ? "Keep the brief out of Git" : "Let the brief be committed" }}</DropdownMenuItem>
              <DropdownMenuItem class="text-[13px]" @select="tell"><Sparkles class="size-3.5" />{{ told ? "Take it out of AGENTS.md and CLAUDE.md" : "Say it in AGENTS.md and CLAUDE.md" }}</DropdownMenuItem>
              <DropdownMenuSeparator /><DropdownMenuItem class="text-[13px] text-destructive" @select="emit('gone')"><Trash2 class="size-3.5" />Delete the brief…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="sm" :class="[ACTION, paneShown && 'bg-selected']" :aria-pressed="paneShown" data-testid="brief-assistant" @click="paneShown = !paneShown"><MessagesSquare />Assistant</Button>
        </div>
        <NoteView v-if="kind === 'notes'" :key="item!" class="flex-1" :site="project.id" :path="item!" :fresh="fresh" @open="open">
          <template #actions><Button size="sm" variant="outline" data-testid="note-task" @click="asTask"><CircleCheckBig />Make a task of it</Button><Button size="icon" variant="ghost" class="size-8" aria-label="Delete the note" title="Delete the note" @click="going = true"><Trash2 /></Button></template>
        </NoteView>
        <DrawingView v-else-if="kind === 'drawings'" :key="item!" class="flex-1" :site="project.id" :path="item!"><template #actions><Button size="icon" variant="ghost" class="size-8" aria-label="Delete the drawing" title="Delete the drawing" @click="going = true"><Trash2 /></Button></template></DrawingView>
        <DocumentView v-else-if="kind === 'documents'" :key="item!" class="flex-1" :site="project.id" :root="project.site.document_root" :path="item!"><template #actions><Button size="icon" variant="ghost" class="size-8" aria-label="Delete the document" title="Delete the document" @click="going = true"><Trash2 /></Button></template></DocumentView>
        <OverviewView v-else :key="project.id" class="flex-1" :project="project" @open="go" @board="emit('board')" />
      </template>
    </div>
    <AssistantPane v-if="project.brief?.there" :key="project.id" :project="project" :starters="starters" greeting="What shall we think about?" @open="open" />
    <div v-if="over" class="pointer-events-none absolute inset-3 z-20 grid place-items-center border-2 border-dashed border-brand bg-background/90"><p class="flex items-center gap-2.5 text-[17px] font-semibold"><Upload class="size-5 text-brand" />Drop to add to the documents</p></div>
    <ConfirmDialog v-model:open="going" title="Delete it?" confirm-label="Move to the bin" tone="danger" :icon="Trash2" @confirm="remove">It goes to the bin of this computer.</ConfirmDialog>
  </div>
</template>
