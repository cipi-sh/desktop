<script setup lang="ts">
import { Plug, Plus } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";

import AddServer from "./AddServer.vue";
import type { Server, Site } from "./api";
import ServerRow from "./ServerRow.vue";
import { useServers } from "./useServers";
import { plural } from "./words";

/** The MCP servers of every project, or of one with those it gets from there. */
const props = defineProps<{ site?: string; framework?: string }>();
const emit = defineEmits<{ file: [path: string]; all: [] }>();

const site = computed<Site>(() => props.site ?? null);
const servers = useServers(() => site.value);
const { servers: all, list, error, load } = servers;
watch(site, () => ((list.value = null), void load()), { immediate: true });

const adding = ref(false);
const editing = ref<Server | null>(null);
const opened = ref<string | null>(null);

const waiting = computed(() => all.value.filter((s) => !s.allowed && !s.hidden));
const groups = computed(() => {
  if (!props.site) return [{ id: "all", title: "", note: "", servers: all.value }];
  const own = all.value.filter((s) => s.from !== "everywhere" && (s.allowed || s.hidden));
  return [
    { id: "waiting", title: "Waiting for your yes", note: "They come with the files of the project. None of them runs before you look at it.", servers: waiting.value },
    { id: "own", title: `Only in ${props.site}`, note: "", servers: own },
    { id: "all", title: "From every project", note: "Turn off the ones this project does not need.", servers: all.value.filter((s) => s.from === "everywhere") },
  ].filter((g) => g.servers.length);
});
function add(): void {
  editing.value = null;
  adding.value = true;
}
function edit(server: Server): void {
  editing.value = server;
  adding.value = true;
}
defineExpose({ add, count: computed(() => all.value.length) });
</script>

<template>
  <section data-testid="mcp-panel">
    <div class="flex items-start justify-between gap-6">
      <p class="min-w-0 max-w-[62ch] text-[13.5px] leading-relaxed text-muted-foreground"><slot name="intro">Tools that Claude Code, Codex and Cursor can use besides the files: your error tracker, a browser, the docs of a library, a server you wrote. You set each one up once, for all three.</slot></p>
      <Button size="sm" class="shrink-0" data-testid="mcp-add-open" @click="add"><Plus />Add a server</Button>
    </div>
    <InfoBanner v-if="error" class="mt-4" variant="destructive">{{ error }}</InfoBanner>
    <InfoBanner v-if="list?.trouble" class="mt-4" variant="warning">{{ list.trouble }} <button type="button" class="font-semibold underline" @click="emit('file', list.trouble.split(' ')[0] ?? '')">Open it</button></InfoBanner>
    <p v-if="!list && !error" class="mt-6 flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Reading the servers…</p>

    <div v-else class="mt-5 space-y-6">
      <div v-for="g in groups" :key="g.id" :data-testid="`mcp-group-${g.id}`">
        <div v-if="g.title" class="mb-2 flex items-baseline gap-3"><h3 class="text-[13.5px] font-semibold">{{ g.title }}</h3><p v-if="g.note" class="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">{{ g.note }}</p>
          <button v-if="g.id === 'all'" type="button" class="shrink-0 text-[12.5px] text-brand hover:underline" @click="emit('all')">Open in Settings</button></div>
        <ul v-if="g.servers.length || $slots.builtin" class="divide-y border" :class="g.id === 'waiting' && 'border-warning/60'">
          <slot v-if="!site" name="builtin" />
          <ServerRow v-for="s in g.servers" :key="`${s.from}/${s.id}`" :server="s" :site="site" :servers="servers" :open="opened === `${s.from}/${s.id}`" @toggle="opened = opened === `${s.from}/${s.id}` ? null : `${s.from}/${s.id}`" @edit="edit(s)" @file="emit('file', $event)" />
        </ul>
      </div>
      <button v-if="list && !all.length" type="button" class="flex w-full items-center gap-4 border border-dashed px-5 py-6 text-left hover:border-brand hover:bg-accent/40" data-testid="mcp-empty" @click="add">
        <Plug class="size-5 shrink-0 text-brand" />
        <span><span class="block text-[14px] font-semibold">{{ site ? `${site} has no server yet` : "No server yet" }}</span><span class="mt-0.5 block text-[13px] text-muted-foreground">Start from Sentry, Laravel Boost, Playwright and others, bring the ones of your other programs, or load one of your own.</span></span>
      </button>
      <p v-else-if="waiting.length > 1" class="text-[12.5px] text-muted-foreground">{{ plural(waiting.length, "server") }} wait. You can leave them there: nothing happens without you.</p>
    </div>

    <AddServer v-model:open="adding" :site="site" :framework="framework" :servers="servers" :editing="editing" @added="opened = null" />
  </section>
</template>
