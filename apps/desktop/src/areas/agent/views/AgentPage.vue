<script setup lang="ts">
import { Check, ChevronDown, FolderTree, SlidersHorizontal } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { keepFiles, keptFile } from "@/areas/site/api";
import ChatPanel from "@/areas/site/assistant/ChatPanel.vue";
import type { Around } from "@/areas/site/assistant/items";
import { useChatNews } from "@/areas/site/assistant/useChatNews";
import DiffView from "@/areas/site/code/DiffView.vue";
import { useBriefs } from "@/areas/brief/store";
import PageHeader from "@/components/PageHeader.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Modal from "@/components/ui/Modal.vue";
import Switch from "@/components/ui/Switch.vue";
import { toastOnError } from "@/lib/toastActions";

import { AGENT } from "../place";
import { among, useAgent } from "../useAgent";

/** One assistant for every project, and for Cipi itself. */
const route = useRoute();
const router = useRouter();
const { chats, projects, chosen, cipi, ready, setCipi } = useAgent();
const { look } = useBriefs();
const panel = ref<InstanceType<typeof ChatPanel> | null>(null);

const refresh = (): Promise<void> => look(projects.value.map((p) => p.id)).catch(() => {});
useChatNews(chats, (id) => route.name === "agent" && chats.chats.active === id, () => void refresh());

// ── the address is the conversation ──
async function arrive(): Promise<void> {
  const { chat } = route.params;
  if (route.query.new) {
    chats.start();
    await router.replace("/agent");
    await nextTick();
    panel.value?.focus();
  } else if (typeof chat === "string" && chat && chat !== chats.chats.active) await chats.show(chat);
  else if (!chat && chats.current()?.items.length) await router.replace(`/agent/${chats.chats.active}`);
}
onMounted(arrive);
// What a first message keeps of the files is kept now: the message waits less.
watch(ready, (is) => is && void keepFiles(AGENT, chosen.value.map((p) => p.id)).catch(() => {}), { immediate: true });
watch(() => [route.params.chat, route.query.new], () => route.name === "agent" && void arrive());
watch(() => [chats.chats.active, chats.current()?.items.length] as const, ([id, length]) => {
  if (route.name === "agent" && id && length && route.params.chat !== id) void router.replace(`/agent/${id}`);
});

const around = computed<Around>(() => ({
  code: { site: AGENT, paths: (chosen.value.length ? chosen.value : projects.value).map((p) => p.id), recent: [] },
  readPaths: async () => {},
  look: refresh,
}));
function toggle(id: string): void {
  among.value = among.value.includes(id) ? among.value.filter((i) => i !== id) : [...among.value, id];
}
const reach = computed(() => (chosen.value.length === 0 ? "All the projects" : chosen.value.length === 1 ? chosen.value[0]!.name : `${chosen.value.length} projects`));

// ── what it names opens in its project ──
function file(path: string, line?: number): void {
  const at = path.indexOf("/");
  const [name, rest] = at < 0 ? [path, ""] : [path.slice(0, at), path.slice(at + 1)];
  const project = projects.value.find((p) => p.id === name);
  if (!project) return;
  const mine = /^\.(brief|docs)\/(.+)$/.exec(rest);
  if (mine?.[1] === "brief" && mine[2]!.startsWith("tasks/")) void router.push({ path: `/tasks/${encodeURIComponent(name)}`, query: { task: mine[2] } });
  else if (mine) void router.push(`/${mine[1]}/${encodeURIComponent(name)}/${mine[2]}`);
  else if (!project.loose) void router.push({ name: "site", params: { name, tab: "code" }, query: rest ? { path: rest, ...(line ? { line: String(line) } : {}) } : {} });
}
const compared = shallowRef<{ path: string; before: string; after: string } | null>(null);
const compare = (moment: string, path: string): void => void toastOnError("Couldn't compare it", async () => {
  const { before, after } = await keptFile(AGENT, moment, path);
  compared.value = { path, before: before ?? "", after: after ?? "" };
});

/** What was chosen is the title of the conversation. */
const starters = computed(() => [
  { name: "What is left to do, project by project?", text: "Look at the tasks, the stories and the changes that are not committed in every project. Tell me project by project what is left to do, what waits for me, and what you would do first. Be short. Change nothing." },
  { name: "What is not pushed yet?", text: "For every project with a Git repository, tell me which branch it is on, what is not committed and what is not pushed. Put those that need me first. Change nothing." },
  { name: "Which packages are old or vulnerable?", text: "Run `composer audit`, `composer outdated --direct` and `npm audit` where they apply, in every project. Give me one list, the most serious first, and say which updates are safe together. Change nothing." },
  cipi.value
    ? { name: "Is everything in Cipi as it should be?", text: "Use the tools of Cipi: run the diagnosis, look at the services, the PHP versions and the recent errors in the logs. Tell me what is wrong and what you would do. Change nothing until I say so." }
    : { name: "Where did I do this already?", text: "In which of my projects is there already a … that works? Compare how they do it, and tell me which one I should copy." },
].map((s) => ({ ...s, text: `${s.name}\n\n${s.text}` })));
const title = computed(() => chats.current()?.title || "New conversation");
const TOOL = "flex h-7 items-center gap-1.5 px-2 text-[12.5px] text-muted-foreground hover:bg-accent hover:text-foreground";
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="agent-page">
    <PageHeader :title="title" docs="/guide/ai-agent" />
    <ChatPanel ref="panel" page class="flex-1" :store="chats" :code="around" :letters="0" :starters="starters" greeting="What shall we do?" @compare="compare" @file="file">
      <template #said>{{ reach === "All the projects" ? `It sees ${projects.length === 1 ? "your project" : `all your ${projects.length} projects`}` : `It sees ${reach}` }}{{ cipi ? ", and runs Cipi for you" : "" }}. Every change to a file can be undone, message by message.</template>
      <template #tools>
        <DropdownMenu>
          <DropdownMenuTrigger as-child><button type="button" :class="TOOL" data-testid="agent-reach" title="The projects it may work in"><FolderTree class="size-3.5" />{{ reach }}<ChevronDown class="size-3 text-faint" /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="max-h-[420px] w-64 overflow-y-auto">
            <DropdownMenuItem class="text-[13px]" @select="among = []"><Check class="size-3.5" :class="chosen.length > 0 && 'invisible'" />All the projects</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem v-for="p in projects" :key="p.id" class="text-[13px]" :data-testid="`reach-${p.id}`" @select.prevent="toggle(p.id)"><Check class="size-3.5" :class="!chosen.includes(p) && 'invisible'" /><span class="min-w-0 truncate">{{ p.name }}</span></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <label class="flex h-7 cursor-pointer items-center gap-2 px-2 text-[12.5px] text-muted-foreground hover:text-foreground" title="Sites, PHP, databases, services, logs and caught mail. It asks before it changes something.">
          <SlidersHorizontal class="size-3.5" />Runs Cipi<Switch :model-value="cipi" aria-label="It may run Cipi" class="scale-[0.8]" data-testid="agent-cipi" @update:model-value="(on) => toastOnError('Couldn\'t change it', () => setCipi(on))" />
        </label>
      </template>
    </ChatPanel>
    <Modal :open="!!compared" :title="compared?.path ?? ''" size="full" @update:open="compared = null"><DiffView v-if="compared" class="h-full border" :path="compared.path" :before="compared.before" :after="compared.after" /></Modal>
  </div>
</template>
