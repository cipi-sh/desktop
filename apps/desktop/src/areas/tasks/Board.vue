<script setup lang="ts">
import { ArrowRight, CircleStop, Lightbulb, MessagesSquare, Plus, Sparkles } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import { ask, paneShown, whoAnswers } from "@/areas/brief/assistant";
import { FLOWS } from "@/areas/brief/lib/guide";
import { intoWork } from "@/areas/brief/lib/prompts";
import { useBriefs } from "@/areas/brief/store";
import { today } from "@/areas/brief/lib/files";
import AssistantPane from "@/areas/brief/ui/AssistantPane.vue";
import WorkBar from "@/areas/brief/ui/WorkBar.vue";
import type { Project } from "@/areas/brief/useProjects";
import type { Agent } from "@/areas/site/assistant/api";
import { useChats } from "@/areas/site/assistant/useChats";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";

import { splitTask } from "./lib/prompts";
import { asStory, type Story } from "./lib/stories";
import { between, COLUMNS, countOf, inColumn, newTask, readTask, saidCounts, writeTask, type Status, type Task } from "./lib/task";
import { useQueue } from "./queue";
import StoryDialog from "./ui/StoryDialog.vue";
import TaskDialog from "./ui/TaskDialog.vue";
import { useBoardDrag } from "./useBoardDrag";

/** What there is to do in a project, and how far it is. */
const props = defineProps<{ project: Project; task?: string | null }>();
const emit = defineEmits<{ brief: [item?: string]; opened: [] }>();

const toast = useToast();
const { patch, put, trash, begin } = useBriefs();
const queue = useQueue(() => props.project);
const work = computed(() => queue.work(props.project.id));
const chats = useChats(props.project.id);
const waits = computed(() => !!work.value.now && chats.chats.open[work.value.now.chat]?.state === "waiting");
const flow = computed(() => props.project.brief?.flow ?? null);

// ── a change is seen at once, and written after ──
const ahead = ref<Record<string, Partial<Task>>>({});
const tasks = computed(() => props.project.tasks.map((t) => (ahead.value[t.path] ? { ...t, ...ahead.value[t.path] } : t)));
const columns = computed(() => COLUMNS.map((c) => ({ ...c, tasks: inColumn(tasks.value, c.status), stories: props.project.stories.filter((s) => s.status === c.status) })));
const counts = computed(() => countOf([...tasks.value, ...props.project.stories]));

async function change(path: string, what: Partial<Task>): Promise<void> {
  const mine = { ...ahead.value[path], ...what };
  ahead.value[path] = mine;
  await toastOnError("Couldn't change the task", () =>
    patch(props.project.id, path, (text) => {
      const was = readTask(path, text);
      const next = { ...was, ...what };
      // The day it was checked, kept only while it is.
      next.finished = next.status === "done" ? next.finished || today() : "";
      return writeTask(next, text);
    }),
  );
  // Another change is on its way.
  if (JSON.stringify(ahead.value[path]) === JSON.stringify(mine)) delete ahead.value[path];
}
function drop(path: string, to: Status, at: number): void {
  const others = inColumn(tasks.value, to).filter((t) => t.path !== path);
  const order = to === "done" ? undefined : between(others[at - 1], others[at]);
  void change(path, { status: to, ...(order === undefined ? {} : { order }) });
}
const { drag, down } = useBoardDrag(drop);
const dragged = computed(() => tasks.value.find((t) => t.path === drag.path));

// ── adding ──
const title = ref("");
const board = ref<HTMLElement | null>(null);
async function add(as: "task" | "story" = "task"): Promise<void> {
  const said = title.value.trim();
  if (!said) return;
  title.value = "";
  await toastOnError("Couldn't add it", async () => {
    if (as === "story" && flow.value) {
      await ask(props.project, asStory(flow.value.kind, await whoAnswers(props.project), said));
      return;
    }
    // A board is a part of the brief: the first task starts it.
    if (!props.project.brief?.pieces.some((p) => p.path === "README.md")) await begin(props.project.id, { title: props.project.name, tell: false, priv: !props.project.site.web_subpath });
    const task = newTask(tasks.value, said);
    await put(props.project.id, task.path, writeTask(task));
    await nextTick();
    board.value?.querySelector(`[data-card="${task.path}"]`)?.scrollIntoView({ block: "nearest" });
  });
}

// ── one task ──
const open = ref<string | null>(null);
const opened = computed(() => tasks.value.find((t) => t.path === open.value) ?? null);
const story = ref<Story | null>(null);
const agent = ref<Agent>("claude");
watch(story, (now) => now && void whoAnswers(props.project).then((a) => (agent.value = a)));
watch(
  () => [props.task, props.project.tasks.length] as const,
  ([path]) => {
    if (!path || !props.project.tasks.some((t) => t.path === path)) return;
    open.value = path;
    emit("opened");
  },
  { immediate: true },
);
const save = (t: Task): void => void change(t.path, { title: t.title, text: t.text, status: t.status, order: t.order, checks: t.checks, rest: t.rest });
async function give(t: Task): Promise<void> {
  open.value = null;
  await toastOnError("Couldn't start", () => queue.give(t));
}
async function remove(t: Task): Promise<void> {
  open.value = null;
  queue.drop(t.path);
  const was = props.project.brief?.pieces.find((p) => p.path === t.path)?.text;
  await toastOnError("Couldn't delete it", async () => {
    await trash(props.project.id, [t.path]);
    toast.success("Deleted the task", t.title, 6000, was ? { label: "Put it back", run: () => void put(props.project.id, t.path, was) } : undefined);
  });
}
async function talk(chat: string): Promise<void> {
  open.value = null;
  await chats.show(chat);
  paneShown.value = true;
}
const makeWork = (): void => void toastOnError("Couldn't start", async () => {
  await ask(props.project, intoWork(flow.value, await whoAnswers(props.project), tasks.value.length));
});
const from = (path: string): void => ((open.value = null), emit("brief", path));

const written = computed(() => props.project.brief?.pieces.some((p) => p.path === "BRIEF.md" && (p.text?.split("\n").length ?? 0) > 2) ?? false);
const starters = computed(() => [
  { name: flow.value ? `Plan the work with ${FLOWS[flow.value.kind].name}` : "Write the tasks from the brief", text: intoWork(flow.value, "claude", tasks.value.length) },
  { name: "What should be done first, and why?", text: "Read `.brief/README.md`, the brief and its tasks. Tell me what should be done first and why, and which tasks are too big, unclear or not needed any more. Change nothing." },
  { name: "Check what is waiting for me", text: "Read `.brief/README.md`, then each task in `.brief/tasks` with `status: review`. For each, look at the code and run what checks it, and tell me whether every line under **Done when** is true. Change nothing." },
]);
const MOST = 15;
const everything = ref(false);
const isBusy = (t: Task): boolean => work.value.now?.path === t.path;
const placed = (status: Status, i: number, list: readonly Task[]): boolean => !!drag.path && drag.over === status && status !== "done" && list.filter((t) => t.path !== drag.path).length > 0 && drag.at === i;
const indexOf = (t: Task, list: readonly Task[]): number => list.filter((o) => o.path !== drag.path).indexOf(t);
</script>

<template>
  <div class="flex h-full min-h-0" data-testid="board">
    <div class="flex min-w-0 flex-1 flex-col">
      <div class="flex min-h-[52px] shrink-0 items-center gap-4 border-b px-5 py-2">
        <template v-if="work.now || work.halted">
          <span class="size-2.5 shrink-0" :class="waits || work.halted ? 'bg-warning' : 'animate-pulse bg-live'" />
          <p class="min-w-0 flex-1 truncate text-[13.5px]" data-testid="board-now">
            <template v-if="work.halted">{{ work.halted }}</template>
            <template v-else>{{ waits ? "It waits for your answer about" : "The assistant is doing" }} <b class="font-semibold">{{ tasks.find((t) => t.path === work.now?.path)?.title }}</b><span class="text-muted-foreground">{{ work.onward ? ", then the rest of the backlog" : work.next.length ? `, then ${work.next.length} more` : "" }}</span></template>
          </p>
          <Button v-if="work.halted" size="sm" variant="ghost" @click="work.halted = ''">Got it</Button>
          <Button v-else size="sm" variant="outline" data-testid="board-stop" @click="queue.stop()"><CircleStop />Stop</Button>
        </template>
        <template v-else>
          <div class="w-36 shrink-0"><WorkBar :work="[...tasks, ...project.stories]" /></div>
          <p class="min-w-0 flex-1 truncate text-[13.5px] text-muted-foreground">{{ saidCounts(counts) }}</p>
          <Button v-if="tasks.some((t) => t.status === 'backlog')" size="sm" data-testid="board-onward" title="One task after the other, from the top" @click="toastOnError('Couldn\'t start', queue.onward)"><Sparkles />Work through the backlog</Button>
        </template>
        <Button variant="ghost" size="sm" :class="paneShown && 'bg-selected'" :aria-pressed="paneShown" @click="paneShown = !paneShown"><MessagesSquare />Assistant</Button>
      </div>

      <div v-if="!project.brief" class="flex flex-1 items-center justify-center"><Spinner class="size-5 text-muted-foreground" /></div>
      <div v-else ref="board" class="scrollbar-slim min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
        <div class="grid h-full min-w-[700px] grid-cols-4 gap-2.5 p-4">
          <section v-for="c in columns" :key="c.status" :data-column="c.status" :aria-label="c.name" class="flex min-h-0 flex-col border bg-muted/40" :class="drag.path && drag.over === c.status && '!border-brand'" :data-testid="`column-${c.status}`">
            <header class="flex h-10 shrink-0 items-center gap-2 px-3.5" :title="c.hint"><h3 class="text-[13.5px] font-semibold">{{ c.name }}</h3><span class="text-xs text-faint">{{ c.tasks.length + c.stories.length || "" }}</span></header>
            <div data-list class="scrollbar-slim min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-3">
              <template v-for="t in c.status === 'done' && !everything ? c.tasks.slice(0, MOST) : c.tasks" :key="t.path">
                <div v-if="placed(c.status, indexOf(t, c.tasks), c.tasks) && t.path !== drag.path" class="h-1 bg-live" />
                <button type="button" :data-card="t.path" data-testid="task-card" class="block w-full touch-none select-none border bg-card px-3 py-2.5 text-left hover:border-brand" :class="[drag.path === t.path && 'opacity-35', isBusy(t) && '!border-l-[3px] !border-l-live']" @pointerdown="down($event, t.path)" @click="open = t.path">
                  <span class="block text-[13.5px] font-medium leading-snug" :class="c.status === 'done' && 'text-muted-foreground'">{{ t.title }}</span>
                  <span class="mt-1.5 flex items-center gap-2.5 text-xs text-faint">
                    <span class="font-mono text-[11px]">{{ t.number }}</span>
                    <span v-if="t.checks.length" :class="t.checks.every((k) => k.done) && 'text-success'">{{ t.checks.filter((k) => k.done).length }}/{{ t.checks.length }}</span>
                    <span v-if="(t.status === 'backlog' || t.status === 'doing') && /^## Sent back/m.test(t.rest)" class="text-warning">sent back</span>
                    <span v-if="isBusy(t)" class="font-medium text-brand">{{ waits ? "waits for you" : "working" }}</span><span v-else-if="work.next.includes(t.path)" class="text-brand">next</span><span v-else-if="t.status === 'doing' && queue.talkOf(t)" class="text-warning">not finished</span>
                  </span>
                </button>
              </template>
              <div v-if="drag.path && drag.over === c.status && c.status !== 'done' && drag.at >= c.tasks.filter((t) => t.path !== drag.path).length" class="h-1 bg-live" />
              <button v-for="s in c.stories.slice(0, c.status === 'done' && !everything ? MOST : undefined)" :key="s.code" type="button" class="block w-full border border-dashed bg-card px-3 py-2.5 text-left hover:border-brand" data-testid="story-card" @click="story = s">
                <span class="block text-[13.5px] font-medium leading-snug" :class="c.status === 'done' && 'text-muted-foreground'">{{ s.title }}</span>
                <span class="mt-1.5 flex items-center gap-2.5 text-xs text-faint"><span class="font-mono text-[11px]">{{ s.code }}</span><span>{{ FLOWS[s.flow].name }}</span><span v-if="s.planned" class="text-brand">planned</span></span>
              </button>
              <button v-if="c.status === 'done' && !everything && Math.max(c.tasks.length, c.stories.length) > MOST" type="button" class="w-full py-1.5 text-center text-[13px] text-brand hover:underline" @click="everything = true">Show all of them</button>
              <form v-if="c.status === 'backlog'" class="pt-0.5" @submit.prevent="add()">
                <label class="flex items-center gap-2 border border-dashed px-3 py-2 focus-within:border-solid focus-within:border-brand focus-within:bg-card"><Plus class="size-4 shrink-0 text-faint" /><input v-model="title" class="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-muted-foreground" placeholder="Add a task" aria-label="Add a task" data-testid="add-task" /></label>
                <div v-if="title.trim() && flow" class="mt-1.5 flex gap-2"><Button type="submit" size="sm" variant="outline" class="h-7 flex-1">Small job</Button><Button type="button" size="sm" variant="outline" class="h-7 flex-1" :title="`${FLOWS[flow.kind].name} makes a story of it`" @click="add('story')">Story</Button></div>
              </form>
              <p v-else-if="!c.tasks.length && !c.stories.length && !drag.path" class="px-2 py-1.5 text-[12.5px] text-faint">{{ c.hint }}</p>
            </div>
          </section>
        </div>
      </div>
      <div v-if="project.brief && !counts.all" class="flex shrink-0 flex-wrap items-center gap-3 border-t bg-card px-5 py-4" data-testid="board-empty">
        <Lightbulb class="size-5 shrink-0 text-brand" /><p class="min-w-[240px] flex-1 text-[13.5px] leading-relaxed"><b class="font-semibold">{{ written ? "The brief is there, the tasks are not." : "Nothing to do yet." }}</b> <span class="text-muted-foreground">{{ written ? "The assistant can write them from it, in order." : "Add a task above, or write a brief and let the assistant make them." }}</span></p>
        <Button v-if="written" size="sm" @click="makeWork"><Sparkles />Make the tasks</Button><Button v-else size="sm" variant="outline" @click="emit('brief')">Go to the brief<ArrowRight /></Button>
      </div>
    </div>
    <AssistantPane v-if="project.brief" :key="project.id" :project="project" :starters="starters" greeting="What shall we do next?" @open="(path) => (path.startsWith('tasks/') ? (open = path) : emit('brief', path))" />
    <TaskDialog :task="opened" :busy="!!opened && isBusy(opened)" :waiting="!!opened && work.next.includes(opened.path)" :talk="opened ? queue.talkOf(opened) : undefined" @close="open = null" @save="save" @give="give" @split="(t) => ((open = null), void ask(project, splitTask(t)))" @trash="remove" @talk="talk" @from="from" />
    <StoryDialog :story="story" :agent="agent" @close="story = null" @step="(prompt) => ((story = null), void ask(project, prompt))" />
    <Teleport to="body">
      <div v-if="dragged" class="pointer-events-none fixed left-0 top-0 z-50 border border-brand bg-card px-3 py-2.5 text-[13.5px] font-medium leading-snug" :style="{ width: `${drag.width}px`, transform: `translate(${drag.x}px, ${drag.y}px) rotate(1.2deg)` }">{{ dragged.title }}</div>
    </Teleport>
  </div>
</template>
