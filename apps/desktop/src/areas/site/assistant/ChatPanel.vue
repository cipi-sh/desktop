<script setup lang="ts">
import { ArrowDown, ChevronDown, Download, FileDiff, History, MessageSquarePlus, PanelRightClose, Plug, RotateCcw, Settings2, Sparkles, Trash2 } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";

import { listServers } from "@/areas/mcp/api";
import { plural } from "@/areas/mcp/words";
import Markdown from "@/components/markdown/Markdown.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { cn } from "@/lib/utils";

import { restoreKept } from "../api";
import { baseName } from "../code/paths";
import type { Agent, ReadyAccount } from "./api";
import AccountsDialog from "./AccountsDialog.vue";
import AskCard from "./AskCard.vue";
import Composer from "./Composer.vue";
import type { Around, Item } from "./items";
import ToolRow from "./ToolRow.vue";
import { useAssistants } from "./useAssistants";
import type { ChatStore } from "./useChats";
import { AGENT_IDS, AGENTS } from "./words";

/** The assistant of a site, beside it. As a `page` it is the one of every
 *  project, and its conversations are listed elsewhere. */
const props = defineProps<{ site?: SiteEntry; page?: boolean; store: ChatStore; code: Around; letters: number; starters?: { name: string; text: string }[]; greeting?: string }>();
const emit = defineEmits<{ hide: []; compare: [moment: string, path: string]; file: [path: string, line?: number]; review: [] }>();

const toast = useToast();
const { overview, load, account, best } = useAssistants();
const chat = computed(() => props.store.current());
const listing = ref(false);
const accounts = ref(false);
const composer = ref<InstanceType<typeof Composer> | null>(null);
const scroller = ref<HTMLElement | null>(null);
const following = ref(true);
const going = ref<string | null>(null);

const paying = computed(() => (chat.value ? account(chat.value.account) : undefined));
const program = computed(() => overview.value?.assistants.find((a) => a.agent === chat.value?.agent));
/** A model of this computer is silent until it has read everything. */
const reading = computed(() => paying.value?.pays === "local" && chat.value?.items.filter((i) => i.kind !== "note").slice(-1)[0]?.kind === "user");
const ready = computed(() => program.value?.installed === true && paying.value?.ready === true);

onMounted(async () => {
  await Promise.all([props.store.load(), load()]);
  if (!props.store.current()) props.store.start();
  settleAccount();
});
/** An empty conversation goes to an account that can answer. */
function settleAccount(): void {
  const now = chat.value;
  if (!now || now.items.length || account(now.account)?.ready) return;
  const found = best(undefined, now.account);
  if (found?.ready) props.store.choose(now, { agent: found.agent, account: found.id });
}
watch(overview, settleAccount);

function start(): void {
  props.store.start();
  listing.value = false;
  settleAccount();
  void nextTick(() => composer.value?.focus());
}
function use(next: ReadyAccount): void {
  if (chat.value) props.store.choose(chat.value, { agent: next.agent, account: next.id });
}

// ── the servers it works with ──
const router = useRouter();
/** What the files of the project bring, that nobody has looked at yet. */
const unseen = ref(0);
const openServers = (): void => void router.push(props.site ? { name: "site", params: { name: props.site.name, tab: "settings" }, query: { part: "mcp" } } : "/general/mcp");
watch(
  () => props.site?.name,
  async (name) => {
    unseen.value = 0;
    if (!name) return;
    const found = await listServers(name).catch(() => null);
    if (name === props.site?.name) unseen.value = found?.servers.filter((s) => !s.allowed && !s.hidden).length ?? 0;
  },
  { immediate: true },
);

// ── what is shown ──
/** Reading and looking around, one after the other, is one line. */
type Shown = Item | { kind: "looked"; id: string; items: Item[] };
const open = ref(new Set<string>());
const shown = computed<Shown[]>(() => {
  const rows: Shown[] = [];
  for (const item of chat.value?.items ?? []) {
    const quiet = item.kind === "tool" && (item.tool === "read" || item.tool === "search") && item.state === "done";
    const last = rows[rows.length - 1];
    if (quiet && last?.kind === "looked") last.items.push(item);
    else if (quiet) rows.push({ kind: "looked", id: `l${item.id}`, items: [item] });
    else if (item.kind !== "tool" || item !== chat.value?.ask?.item) rows.push(item);
  }
  return rows;
});
function lookedAt(items: Item[]): string {
  const reads = items.filter((i) => i.kind === "tool" && i.tool === "read").length;
  const searches = items.length - reads;
  return [reads && `Read ${reads} ${reads === 1 ? "file" : "files"}`, searches && `${reads ? "searched" : "Searched"} ${searches} ${searches === 1 ? "time" : "times"}`].filter(Boolean).join(", ");
}
const toggle = (id: string): void => void (open.value.has(id) ? open.value.delete(id) : open.value.add(id));

const memory = computed(() => {
  const now = chat.value?.memory;
  return now ? Math.min(100, Math.round((now.used / now.size) * 100)) : null;
});

function toEnd(): void {
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight;
}
function onScroll(): void {
  const box = scroller.value;
  if (box) following.value = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
}
watch(
  () => [chat.value?.id, chat.value?.items.length, chat.value?.ask, (chat.value?.items[chat.value.items.length - 1] as { text?: string } | undefined)?.text],
  ([id], [before]) => {
    if (id !== before) following.value = true;
    if (following.value) void nextTick(toEnd);
  },
);

/** `app/Models/User.php:42` in what it says opens there. */
function link(href: string): void {
  const match = /^(?:\.\/)?(.+?)(?::(\d+))?(?:[:-]\d+)?(?:#L(\d+).*)?$/.exec(href);
  if (match?.[1]) emit("file", match[1], Number(match[2] ?? match[3]) || undefined);
}

// ── going back ──
const back = ref<{ moment: string; paths: string[]; all: boolean } | null>(null);
async function restore(): Promise<void> {
  const to = back.value;
  const now = chat.value;
  if (!to || !now) return;
  try {
    await restoreKept(props.code.code.site, to.moment, to.paths);
    for (const item of now.items) if (item.kind === "changes" && item.moment === to.moment) item.undone = true;
    props.store.save(now, true);
    await props.code.look();
    toast.success("The files are as they were before that message");
  } catch (e) {
    toast.error("Couldn't put the files back", (e as IpcError).message);
  }
}

function asMarkdown(): string {
  const now = chat.value;
  if (!now) return "";
  const parts = now.items.map((i) => {
    if (i.kind === "user") return `## ${i.text}`;
    if (i.kind === "text") return i.text;
    if (i.kind === "tool") return `- ${i.tool}: \`${i.title}\``;
    if (i.kind === "changes") return i.files.map((f) => `- ${f.what}: \`${f.path}\` (+${f.added} −${f.removed})`).join("\n");
    return "";
  });
  return `# ${now.title}\n\n${parts.filter(Boolean).join("\n\n")}\n`;
}
function download(): void {
  const url = URL.createObjectURL(new Blob([asMarkdown()], { type: "text/markdown" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${(chat.value?.title || "conversation").replace(/[^\w -]+/g, "").slice(0, 60)}.md` });
  a.click();
  URL.revokeObjectURL(url);
}

const STARTERS = computed(() => {
  if (props.starters) return props.starters;
  const laravel = props.site?.framework === "laravel";
  const wordpress = props.site?.framework === "wordpress";
  return [
    { name: "Explain this project", text: "Explain how this project is organised: what it does, where the main parts are, and how to run its tests. Be short." },
    { name: "Find what is broken", text: laravel ? "Look at storage/logs/laravel.log for recent errors, find the cause of the most frequent one and propose a fix." : wordpress ? "Look at wp-content/debug.log and the active theme and plugins for recent errors, and propose a fix for the most frequent one." : "Look for recent errors in the logs of this project, find the cause of the most frequent one and propose a fix." },
    { name: "Review my changes", text: "Review the changes that are not committed yet. Look for bugs and security problems first. Do not change anything." },
  ];
});
const ago = (time: number): string => {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h`;
  return new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const DOTS = { working: "bg-live animate-pulse", waiting: "bg-warning", failed: "bg-destructive", idle: "bg-transparent" };
const stateOf = (id: string) => props.store.chats.open[id]?.state ?? "idle";

defineExpose({
  mention: (path: string) => composer.value?.insert(`@${path}`),
  write: (text: string) => composer.value?.write(text),
  focus: () => composer.value?.focus(),
});
const TOOL = "grid size-7 shrink-0 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground";
const pick = (agent: Agent): ReadyAccount[] => overview.value?.accounts.filter((a) => a.agent === agent && a.ready) ?? [];
</script>

<template>
  <section class="flex h-full min-h-0 flex-col bg-background" aria-label="Assistant" data-testid="chat-panel">
    <header class="flex h-9 shrink-0 items-center gap-0.5 border-b pl-1.5 pr-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button type="button" class="flex h-7 min-w-0 items-center gap-1.5 px-2 text-[13px] font-semibold hover:bg-accent" data-testid="chat-agent">
            <Sparkles class="size-3.5 shrink-0 text-brand" /><span class="truncate">{{ chat ? AGENTS[chat.agent].name : "Assistant" }}</span>
            <span v-if="paying && (!paying.usual || paying.pays === 'local')" class="truncate text-xs font-normal text-faint">{{ paying.name }}</span><ChevronDown class="size-3 shrink-0 text-faint" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-64">
          <template v-for="id in AGENT_IDS" :key="id">
            <DropdownMenuItem v-for="a in pick(id)" :key="a.id" :class="cn('text-[13px]', a.id === chat?.account && 'bg-selected')" @select="use(a)">
              <span class="min-w-0 flex-1"><span class="block font-medium">{{ AGENTS[id].name }}</span><span class="block truncate text-xs text-muted-foreground">{{ a.pays === "local" ? "This computer, free" : a.usual ? (a.who ?? a.name) : a.name }}{{ a.pays === "key" ? ", billed by use" : "" }}</span></span>
            </DropdownMenuItem>
          </template>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="text-[13px]" @select="accounts = true"><Settings2 class="size-3.5" />Assistants and accounts…</DropdownMenuItem>
          <DropdownMenuItem class="text-[13px]" data-testid="chat-servers" @select="openServers"><Plug class="size-3.5" />MCP servers…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span class="flex-1" />
      <span v-if="memory !== null && memory >= 50" class="px-1 text-[11px]" :class="memory >= 85 ? 'text-warning' : 'text-faint'" :title="`The assistant has ${memory}% of its memory taken. Start another conversation when you change subject.`">{{ memory }}%</span>
      <slot name="tools" />
      <button v-if="page && chat?.items.length" type="button" :class="TOOL" aria-label="Download the conversation" title="Download the conversation" @click="download"><Download class="size-3.5" /></button>
      <template v-if="!page">
      <button type="button" :class="[TOOL, listing && 'bg-selected text-foreground']" aria-label="Conversations" title="Conversations" :aria-pressed="listing" @click="listing = !listing"><History class="size-3.5" /></button>
      <button type="button" :class="TOOL" aria-label="New conversation" title="New conversation" data-testid="new-chat" @click="start"><MessageSquarePlus class="size-3.5" /></button>
      <button type="button" :class="TOOL" aria-label="Hide the assistant" title="Hide the assistant" @click="emit('hide')"><PanelRightClose class="size-3.5" /></button>
      </template>
    </header>

    <div v-if="listing" class="scrollbar-slim min-h-0 flex-1 overflow-y-auto py-1.5">
      <p v-if="!store.chats.list.length" class="px-4 py-3 text-[13px] text-muted-foreground">No conversation yet on this site.</p>
      <div v-for="h in store.chats.list" :key="h.id" class="group flex items-center gap-2.5 px-3 py-2 hover:bg-accent/60" :class="h.id === chat?.id && 'bg-selected'">
        <span class="size-2 shrink-0" :class="DOTS[stateOf(h.id)]" :title="stateOf(h.id)" />
        <button type="button" class="min-w-0 flex-1 text-left" @click="store.show(h.id), (listing = false)">
          <span class="block truncate text-[13px] font-medium">{{ h.title }}</span><span class="block text-xs text-faint">{{ AGENTS[h.agent].name }}, {{ ago(h.changed) }}</span>
        </button>
        <button type="button" class="text-faint opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100" :aria-label="`Delete ${h.title}`" title="Delete" @click="going = h.id"><Trash2 class="size-3.5" /></button>
      </div>
    </div>

    <div v-else ref="scroller" class="scrollbar-slim relative min-h-0 flex-1 overflow-y-auto" @scroll.passive="onScroll">
      <div v-if="!chat?.items.length" class="flex min-h-full flex-col gap-4 p-4" :class="page ? 'mx-auto w-full max-w-[820px] justify-center' : 'justify-end'">
        <div v-if="overview && !ready" class="border bg-card p-4" data-testid="chat-setup">
          <h3 class="text-[15px] font-semibold">{{ page ? "An assistant for all your projects" : "Work on this site with an assistant" }}</h3>
          <p class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">Claude Code, Codex or Cursor, with the subscription you already pay for, with an API key or with a model that runs on this computer. It reads and changes the files of {{ page ? "your projects" : "this site" }}, and every change can be undone.</p>
          <Button size="sm" class="mt-3" data-testid="chat-connect" @click="accounts = true">Choose one</Button>
        </div>
        <template v-else-if="ready">
          <div><h3 :class="page ? 'text-[24px] font-bold leading-tight' : 'text-[15px] font-semibold'">{{ greeting ?? `What shall we do on ${site?.name}?` }}</h3><p class="mt-1 text-[13px] text-muted-foreground"><slot name="said">Every change can be undone, message by message.</slot></p></div>
          <div :class="page ? 'grid grid-cols-2 border-l border-t [&>button]:border-b [&>button]:border-r [&>button]:bg-card [&>button]:py-3.5' : 'divide-y border bg-card'">
            <button v-for="s in STARTERS" :key="s.name" type="button" class="block w-full px-3 py-2.5 text-left text-[13px] font-medium hover:bg-accent/60" @click="composer?.write(s.text)">{{ s.name }}</button>
          </div>
        </template>
        <p v-else class="flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Looking for your assistants…</p>
      </div>

      <div v-else class="space-y-3 p-3.5" :class="page && 'mx-auto w-full max-w-[820px] py-6'" data-testid="chat-items">
        <template v-for="item in shown" :key="item.id">
          <div v-if="item.kind === 'user'" class="ml-6 select-text border-l-2 border-l-live bg-muted px-3 py-2 text-[13.5px] leading-relaxed">
            <p class="whitespace-pre-wrap break-words">{{ item.text }}</p>
            <p v-if="item.files.length" class="mt-1 text-xs text-muted-foreground">{{ item.files.map(baseName).join(", ") }}</p>
          </div>
          <Markdown v-else-if="item.kind === 'text'" :text="item.text" @link="link" />
          <div v-else-if="item.kind === 'thinking'" class="text-[12.5px] text-muted-foreground">
            <button type="button" class="flex items-center gap-1.5 text-faint hover:text-foreground" :aria-expanded="open.has(item.id)" @click="toggle(item.id)"><Spinner v-if="item.live" class="size-3" />{{ item.live ? "Thinking" : "Thought" }}<ChevronDown class="size-3 transition-transform" :class="!open.has(item.id) && '-rotate-90'" /></button>
            <p v-if="open.has(item.id)" class="mt-1 select-text whitespace-pre-wrap border-l pl-3 leading-relaxed">{{ item.text }}</p>
          </div>
          <div v-else-if="item.kind === 'looked'" class="text-[12.5px]">
            <button type="button" class="flex items-center gap-1.5 text-faint hover:text-foreground" :aria-expanded="open.has(item.id)" @click="toggle(item.id)">{{ lookedAt(item.items) }}<ChevronDown class="size-3 transition-transform" :class="!open.has(item.id) && '-rotate-90'" /></button>
            <div v-if="open.has(item.id)" class="mt-1.5 space-y-1"><template v-for="i in item.items" :key="i.id"><ToolRow v-if="i.kind === 'tool'" :item="i" @file="emit('file', $event)" /></template></div>
          </div>
          <ToolRow v-else-if="item.kind === 'tool'" :item="item" @file="emit('file', $event)" />
          <ul v-else-if="item.kind === 'todo'" class="space-y-1 border bg-card px-3 py-2.5 text-[13px]" aria-label="What it has to do">
            <li v-for="(t, i) in item.list" :key="i" class="flex gap-2"><span class="mt-[5px] size-2.5 shrink-0 border" :class="t.state === 'done' ? 'border-success bg-success' : t.state === 'doing' ? 'border-live bg-live' : 'border-input'" /><span :class="t.state === 'done' && 'text-faint line-through'">{{ t.text }}</span></li>
          </ul>
          <div v-else-if="item.kind === 'changes'" class="border bg-card text-[12.5px]" data-testid="chat-changes">
            <div class="flex items-center gap-2 border-b px-3 py-2"><FileDiff class="size-3.5 text-faint" /><span class="flex-1 font-semibold" :class="item.undone && 'text-faint line-through'">{{ item.files.length }} {{ item.files.length === 1 ? "file" : "files" }} changed</span>
              <span v-if="item.undone" class="text-xs text-faint">undone</span>
              <button v-else type="button" class="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" data-testid="undo-turn" @click="back = { moment: item.moment, paths: item.files.map((f) => f.path), all: true }"><RotateCcw class="size-3" />Undo</button>
            </div>
            <button v-for="f in item.files.slice(0, open.has(item.id) ? undefined : 8)" :key="f.path" type="button" class="flex h-7 w-full items-center gap-2 px-3 text-left hover:bg-accent/60" :title="`See what changed in ${f.path}`" @click="emit('compare', item.moment, f.path)">
              <span class="min-w-0 flex-1 truncate font-mono text-[12px]" :class="f.what === 'removed' && 'line-through'">{{ f.path }}</span><span v-if="f.added" class="text-xs text-success">+{{ f.added }}</span><span v-if="f.removed" class="text-xs text-destructive">−{{ f.removed }}</span>
            </button>
            <button v-if="item.files.length > 8 && !open.has(item.id)" type="button" class="px-3 py-1.5 text-xs text-brand hover:underline" @click="toggle(item.id)">{{ item.files.length - 8 }} more</button>
          </div>
          <div v-else-if="item.kind === 'note'" :class="item.tone === 'bad' ? 'border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive' : 'text-center text-xs text-faint'">
            <p class="select-text whitespace-pre-wrap break-words">{{ item.text }}</p><Button v-if="item.signIn" size="sm" variant="outline" class="mt-2 text-foreground" @click="accounts = true">Sign in</Button>
          </div>
        </template>
        <AskCard v-if="chat.ask" :key="chat.ask.request" :ask="chat.ask" @answer="(yes, more) => chat && store.answer(chat, yes, more)" />
        <p v-if="chat.state === 'working'" class="flex items-center gap-2 text-[12.5px] text-faint" aria-live="polite"><Spinner class="size-3.5" />{{ reading ? "The model is loaded, reads its instructions and thinks. In a new conversation this takes the longest." : "Working" }}</p>
      </div>
      <button v-if="!following && chat?.items.length" type="button" class="sticky bottom-3 left-1/2 -ml-4 grid size-8 place-items-center border bg-card shadow-md hover:bg-accent" aria-label="Go to the end" title="Go to the end" @click="toEnd"><ArrowDown class="size-4" /></button>
    </div>

    <div v-if="chat?.items.length && !listing && (!page || (chat.cost && paying?.pays === 'key'))" class="flex h-7 shrink-0 items-center gap-3 px-3 text-xs text-muted-foreground" :class="page ? 'mx-auto w-full max-w-[820px]' : 'border-t'">
      <button v-if="letters" type="button" class="hover:text-foreground hover:underline" @click="emit('review')">{{ letters }} {{ letters === 1 ? "change" : "changes" }} to commit</button>
      <span class="flex-1" /><span v-if="chat.cost && paying?.pays === 'key'" title="What this conversation cost so far">${{ chat.cost.toFixed(2) }}</span>
      <button v-if="!page" type="button" class="text-faint hover:text-foreground" aria-label="Download the conversation" title="Download the conversation" @click="download"><Download class="size-3.5" /></button>
    </div>
    <button v-if="unseen && ready && !listing" type="button" class="flex shrink-0 items-center gap-2 border-t bg-warning/10 px-3 py-1.5 text-left text-[12.5px] hover:bg-warning/20" data-testid="chat-unseen" @click="openServers"><Plug class="size-3.5 shrink-0 text-warning" /><span class="min-w-0 flex-1">This project brings {{ plural(unseen, "MCP server") }}. {{ unseen === 1 ? "It waits" : "They wait" }} for your yes.</span><span class="font-semibold text-brand">Look</span></button>
    <Composer v-if="chat && ready && !listing" ref="composer" :chat="chat" :store="store" :code="code" :page="page" />

    <AccountsDialog v-model:open="accounts" :agent="chat?.agent ?? 'claude'" @use="use" />
    <ConfirmDialog :open="back !== null" title="Put the files back?" confirm-label="Put them back" tone="danger" :icon="RotateCcw" @update:open="!$event && (back = null)" @confirm="restore">
      {{ back?.paths.length === 1 ? `${baseName(back.paths[0] ?? "")} goes` : `${back?.paths.length ?? 0} files go` }} back to how they were before that message. Whatever you changed in them since then goes too. The database and the commands it ran are not undone.
    </ConfirmDialog>
    <ConfirmDialog :open="going !== null" title="Delete the conversation?" confirm-label="Delete" tone="danger" :icon="Trash2" @update:open="!$event && (going = null)" @confirm="going && store.remove(going)">The files stay as they are.</ConfirmDialog>
  </section>
</template>
