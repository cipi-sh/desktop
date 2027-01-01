<script setup lang="ts">
import { ChevronDown, Play, Plus, TriangleAlert, X } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import TerminalPane from "@/areas/vault/ssh/components/TerminalPane.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { readFile } from "../api";
import { runsOf, type RunGroup } from "./runs";
import type { CodeStore } from "./useCode";
import type { ShellStore } from "./useShells";

/** The terminals of the site, and its usual commands. */
const props = defineProps<{ store: ShellStore; code: CodeStore; framework: string | null }>();
const emit = defineEmits<{ hide: [] }>();

const active = computed(() => props.store.shells.list.find((s) => s.id === props.store.shells.active));
const groups = ref<RunGroup[]>([]);
async function readRuns(): Promise<void> {
  const names = (props.code.code.folders[""] ?? []).map((e) => e.name);
  const text = (name: string): Promise<string | null> =>
    names.includes(name) ? readFile(props.code.code.site, name).then((f) => f.text, () => null) : Promise.resolve(null);
  groups.value = runsOf(props.framework, await text("composer.json"), await text("package.json"), names);
}
watch(
  () => props.store.shells.list.length,
  (count, before) => {
    if (before && !count) emit("hide");
  },
);
type Command = RunGroup["commands"][number];
const asking = ref<Command | null>(null);
function start(command: Command | null, sure = false): void {
  if (!command) return;
  if (command.loses && !sure) asking.value = command;
  else void props.store.open({ run: command.run, title: command.run });
}
const nameOf = (title: string, n: number): string => title || `Terminal ${n + 1}`;
</script>

<template>
  <section class="flex h-full min-h-0 flex-col bg-terminal text-terminal-foreground" aria-label="Terminals" data-testid="terminal-dock">
    <header class="flex h-9 shrink-0 items-center border-b border-white/10 pr-1.5">
      <div role="tablist" aria-label="Terminals" class="scrollbar-none flex h-full min-w-0 overflow-x-auto">
        <div
          v-for="(shell, i) in store.shells.list"
          :key="shell.id"
          role="tab"
          tabindex="0"
          :aria-selected="shell.id === store.shells.active"
          :class="cn('group flex max-w-[220px] shrink-0 cursor-pointer items-center gap-2 pl-3 pr-1.5 text-[12.5px]', shell.id === store.shells.active ? 'bg-white/10' : 'text-terminal-foreground/60 hover:bg-white/5')"
          @click="store.shells.active = shell.id"
          @keydown.enter="store.shells.active = shell.id"
          @mousedown.middle.prevent="store.close(shell.id)"
        >
          <span class="size-1.5 shrink-0" :class="shell.pane.state.state === 'open' ? 'bg-live' : shell.pane.state.state === 'opening' ? 'bg-warning' : 'bg-white/30'" />
          <span class="truncate">{{ nameOf(shell.title, i) }}</span>
          <button type="button" class="grid size-5 place-items-center opacity-0 hover:bg-white/10 focus-visible:opacity-100 group-hover:opacity-100" :aria-label="`Close ${nameOf(shell.title, i)}`" @click.stop="store.close(shell.id)"><X class="size-3" /></button>
        </div>
      </div>
      <button type="button" class="ml-1 grid size-7 shrink-0 place-items-center text-terminal-foreground/70 hover:bg-white/10" aria-label="New terminal" title="New terminal" data-testid="new-terminal" @click="store.open()"><Plus class="size-3.5" /></button>
      <span class="flex-1" />
      <DropdownMenu @update:open="$event && readRuns()">
        <DropdownMenuTrigger as-child>
          <button type="button" class="flex h-7 items-center gap-1.5 px-2 text-[12.5px] text-terminal-foreground/80 hover:bg-white/10" data-testid="run-menu"><Play class="size-3 fill-current" />Run<ChevronDown class="size-3" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" class="scrollbar-slim max-h-[60vh] w-72 overflow-y-auto">
          <template v-for="group in groups" :key="group.name">
            <p class="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.6px] text-faint">{{ group.name }}</p>
            <DropdownMenuItem v-for="c in group.commands" :key="c.run" class="justify-between text-[13px]" :title="c.run" @select="start(c)">
              <span class="truncate">{{ c.name }}</span>
            </DropdownMenuItem>
          </template>
          <p v-if="!groups.length" class="px-2 py-2 text-[13px] text-muted-foreground">Nothing to run was found in this site.</p>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" class="grid size-7 place-items-center text-terminal-foreground/70 hover:bg-white/10" aria-label="Hide the terminals" title="Hide the terminals. What runs in them goes on" @click="emit('hide')"><ChevronDown class="size-4" /></button>
    </header>
    <TerminalPane v-if="active" :key="active.id" :pane="active.pane" :several="false" focused @again="active.pane.open('')" />
    <ConfirmDialog :open="asking !== null" :title="`${asking?.name ?? ''}?`" confirm-label="Run it" tone="danger" :icon="TriangleAlert" @update:open="!$event && (asking = null)" @confirm="start(asking, true)">{{ asking?.loses }} It runs <code class="font-mono text-xs">{{ asking?.run }}</code>.</ConfirmDialog>
  </section>
</template>
