<script setup lang="ts">
import { ChevronRight, CodeXml, Ellipsis, FilePlus2, GitCommitHorizontal, History, MessagesSquare, PencilLine, Sparkles, Trash2 } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import { ask, paneShown } from "@/areas/brief/assistant";
import AssistantPane from "@/areas/brief/ui/AssistantPane.vue";
import { useProject } from "@/areas/brief/useProjects";
import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { usePoll } from "@/composables/usePoll";
import { openInBrowser } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { toastOnError } from "@/lib/toastActions";

import { FOLDER } from "./api";
import { pageAt, resolve } from "./lib/links";
import { LEARN, REVIEW, update, writeAll } from "./lib/prompts";
import { HOME } from "./lib/templates";
import { above } from "./lib/tree";
import PageTree from "./PageTree.vue";
import { useDocsStore } from "./store";
import PageDialogs from "./ui/PageDialogs.vue";
import StartPane from "./ui/StartPane.vue";
import { asked, ELSEWHERE, fresh, useProjectDocs } from "./useDocs";
import BesideView from "./views/BesideView.vue";
import PageView from "./views/PageView.vue";

/** The docs of a project, and the assistant beside them. `tree` is for where
 *  the sidebar does not show the pages. */
const props = defineProps<{ site: SiteEntry; url: string; page: string; anchor?: string; tree?: boolean }>();
const emit = defineEmits<{ open: [id: string, anchor?: string]; code: [path: string, line?: number] }>();

const toast = useToast();
const store = useDocsStore();
const name = props.site.name;
const { docs, git, home, byId, pages, groups } = useProjectDocs(() => name);
const project = useProject(() => name, () => props.site, () => props.url);
const refresh = async (): Promise<void> => void (await Promise.allSettled([store.look([name]), store.lookGit([name]), store.lookBeside(name)]));
void refresh().then(() => store.freshen(name).catch(() => {}));
usePoll(() => store.look([name]), 5_000);
usePoll(() => Promise.allSettled([store.lookGit([name]), store.lookBeside(name)]), 30_000);

// ── which page ──
const beside = computed(() => (props.page.startsWith(ELSEWHERE) ? (groups.value.flatMap((g) => g.pages).find((p) => p.id === props.page) ?? null) : null));
/** `how/mail.md` and `how/README.md`, as they are written in files, too. */
const leaf = computed(() => byId.value.get(props.page) ?? pages.value.find((p) => p.file === props.page) ?? null);
const trail = computed(() => {
  const out = [];
  for (let id = above(leaf.value?.id ?? ""); id; id = above(id)) out.unshift(byId.value.get(id)!);
  return out;
});
const editing = ref(false);
const view = ref<InstanceType<typeof PageView> | null>(null);
watch(() => props.page, (now) => {
  editing.value = fresh.value === `${name}/${now}`;
  fresh.value = null;
}, { immediate: true });
function open(id: string, isNew = false): void {
  if (isNew) fresh.value = `${name}/${id}`;
  if (isNew && id === props.page) editing.value = true;
  else emit("open", id);
}
/** Where a link of the page being read leads. */
function follow(href: string): void {
  const here = beside.value ? `../${beside.value.path}` : (leaf.value?.file ?? "README.md");
  const to = resolve(here, href);
  if (!to) return;
  if ("web" in to) return void openInBrowser(to.web).catch(() => {});
  if ("code" in to) {
    const other = groups.value.flatMap((g) => g.pages).find((p) => p.path === to.code);
    return other ? emit("open", other.id) : emit("code", to.code, to.line);
  }
  const file = pageAt(to.page, new Set(pages.value.map((p) => p.file)));
  const page = pages.value.find((p) => p.file === file);
  if (page) emit("open", page.id, to.anchor || undefined);
  else if (docs.value?.pages.some((p) => p.path === to.page)) emit("code", `${FOLDER}/${to.page}`);
  else toast.info("There is no page there", to.page);
}
const writeSection = (): void => void toastOnError("Couldn't make the page", async () => {
  const l = leaf.value;
  if (!l) return;
  const { write } = await import("@/areas/brief/write");
  await write(name, `${FOLDER}/${l.id}.md`, `# ${l.title}\n`);
  await store.after(name);
  editing.value = true;
});

// ── the assistant ──
async function say(text: string): Promise<void> {
  editing.value = false;
  await view.value?.flush();
  if (project.value) await toastOnError("Couldn't ask it", () => ask(project.value!, text));
}
const writeDocs = (): Promise<void> => say(writeAll(docs.value, pages.value.length > 1));
const updatePage = (): Promise<void> => say(update(leaf.value!.file!, git.value?.behind[leaf.value!.file!]));
const busy = ref(false);
async function start(byAssistant: boolean, tellThem: boolean): Promise<void> {
  busy.value = true;
  await toastOnError("Couldn't start the docs", async () => {
    await store.begin(name, { title: name, body: byAssistant ? "" : HOME, say: tellThem });
    if (byAssistant) await writeDocs();
    else editing.value = true;
  });
  busy.value = false;
}
const starters = computed(() => [
  ...(leaf.value?.file && leaf.value.id ? [{ name: `Bring "${leaf.value.title}" up to date`, text: update(leaf.value.file, git.value?.behind[leaf.value.file]) }] : []),
  { name: pages.value.length > 1 ? "Write what is missing" : "Write the docs of this project", text: writeAll(docs.value, pages.value.length > 1) },
  { name: "What is wrong, and what is missing?", text: REVIEW },
  { name: "I am new here: where do I start?", text: LEARN },
]);

// ── the assistants of others ──
const told = ref(true);
watch(() => docs.value?.there, (there) => there && void store.isTold(name).then((is) => (told.value = is)).catch(() => {}), { immediate: true });
const tell = (): void => void toastOnError("Couldn't change it", async () => {
  await store.tellAssistants(name, !told.value);
  told.value = await store.isTold(name);
  toast.success(told.value ? "AGENTS.md and CLAUDE.md point to the docs" : "AGENTS.md and CLAUDE.md say nothing of the docs any more");
});
const open_ = computed(() => git.value?.changed.length ?? 0);
const ACTION = "h-8 text-[13px]";
</script>

<template>
  <div class="relative flex h-full min-h-0" data-testid="docs-workspace">
    <aside v-if="tree && docs?.there" class="scrollbar-slim w-[230px] shrink-0 overflow-y-auto border-r bg-sidebar pt-3"><PageTree :site="name" :current="page" @open="open" /></aside>
    <div class="flex min-w-0 flex-1 flex-col">
      <div v-if="!docs" class="flex flex-1 items-center justify-center"><Spinner class="size-5 text-muted-foreground" /></div>
      <StartPane v-else-if="!docs.there && !beside" class="flex-1" :site="site" :busy="busy" @start="start" />
      <template v-else>
        <div class="flex h-10 shrink-0 items-center gap-1 border-b bg-background pl-5 pr-3">
          <nav class="flex min-w-0 flex-1 items-center gap-1 text-[13px] text-muted-foreground" aria-label="Where this page is">
            <template v-if="beside"><span class="truncate font-mono text-xs">{{ beside.path }}</span></template>
            <template v-else-if="leaf?.id"><button type="button" class="shrink-0 hover:text-foreground" @click="emit('open', '')">{{ home?.title ?? "Home" }}</button><template v-for="t in trail" :key="t.id"><ChevronRight class="size-3 shrink-0 text-faint" /><button type="button" class="min-w-0 truncate hover:text-foreground" @click="emit('open', t.id)">{{ t.title }}</button></template><ChevronRight class="size-3 shrink-0 text-faint" /><span class="min-w-0 truncate text-foreground">{{ leaf.title }}</span></template>
          </nav>
          <span v-if="editing && view" class="mr-1 shrink-0 text-xs text-faint" aria-live="polite">{{ view.said }}</span>
          <Button v-if="open_ && !editing" variant="ghost" size="sm" :class="[ACTION, 'text-brand']" data-testid="docs-commit" @click="asked = { what: 'commit' }"><GitCommitHorizontal />Commit {{ open_ }}</Button>
          <Button v-if="leaf?.file && !beside" size="sm" :variant="editing ? 'default' : 'outline'" class="h-7" data-testid="doc-edit" @click="editing = !editing"><template v-if="editing">Done</template><template v-else><PencilLine />Edit</template></Button>
          <DropdownMenu v-if="!beside">
            <DropdownMenuTrigger as-child><Button variant="ghost" size="icon" class="size-8" aria-label="More" title="More" data-testid="docs-more"><Ellipsis /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-64">
              <DropdownMenuItem class="text-[13px]" @select="asked = { what: 'new', parent: leaf?.id ?? '' }"><FilePlus2 class="size-3.5" />New page{{ leaf?.id ? " under this" : "" }}</DropdownMenuItem>
              <template v-if="leaf?.file">
                <DropdownMenuItem class="text-[13px]" @select="asked = { what: 'history', leaf }"><History class="size-3.5" />History</DropdownMenuItem>
                <DropdownMenuItem class="text-[13px]" @select="emit('code', `${FOLDER}/${leaf.file}`)"><CodeXml class="size-3.5" />Open as a file</DropdownMenuItem>
              </template>
              <DropdownMenuItem v-if="leaf?.id" class="text-[13px] text-destructive" @select="asked = { what: 'delete', leaf }"><Trash2 class="size-3.5" />Delete…</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem class="text-[13px]" @select="writeDocs"><Sparkles class="size-3.5" />{{ pages.length > 1 ? "Write what is missing" : "Let the assistant write them" }}</DropdownMenuItem>
              <DropdownMenuItem class="text-[13px]" @select="tell"><MessagesSquare class="size-3.5" />{{ told ? "Take them out of AGENTS.md and CLAUDE.md" : "Say it in AGENTS.md and CLAUDE.md" }}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="sm" :class="[ACTION, paneShown && 'bg-selected']" :aria-pressed="paneShown" data-testid="docs-assistant" @click="paneShown = !paneShown"><MessagesSquare />Assistant</Button>
        </div>
        <p v-if="git?.ignored" class="flex items-center gap-3 border-b bg-warning/10 px-5 py-2 text-[13px]"><span class="flex-1"><code>.gitignore</code> leaves <code>.docs</code> out: nobody else gets these pages.</span><Button size="sm" variant="outline" class="h-7" @click="toastOnError('Couldn\'t change it', () => store.letIn(name))">Let them in</Button></p>
        <BesideView v-if="beside" :key="beside.id" class="min-h-0 flex-1" :site="name" :page="beside" :anchor="anchor" @link="follow" @code="emit('code', $event)" />
        <PageView v-else-if="leaf?.file" :key="leaf.file" ref="view" v-model:editing="editing" class="min-h-0 flex-1" :site="name" :id="leaf.id" :file="leaf.file" :anchor="anchor" @link="follow" @open="emit('open', $event)" @code="emit('code', $event)" @write="updatePage" @update="updatePage" />
        <EmptyState v-else-if="leaf" page :title="leaf.title" description="This section has no page of its own yet."><Button size="sm" variant="outline" @click="writeSection"><PencilLine />Write it</Button></EmptyState>
        <EmptyState v-else page title="There is no such page" description="It was moved or deleted."><Button size="sm" variant="outline" @click="emit('open', '')">Home</Button></EmptyState>
      </template>
    </div>
    <AssistantPane v-if="docs?.there && project" :project="project" :home="FOLDER" :starters="starters" greeting="What shall we write?" @open="emit('open', $event)" @changed="refresh" />
    <PageDialogs :site="name" :current="leaf?.id ?? null" @open="open" />
  </div>
</template>
