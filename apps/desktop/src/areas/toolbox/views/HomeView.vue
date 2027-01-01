<script setup lang="ts">
import { CornerDownLeft, Lock, Search, X } from "lucide-vue-next";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import { asText, detect, type Suggestion } from "../lib/detect";
import { handOver } from "../lib/handover";
import { isPinned, pinnedTools, recentTools } from "../lib/shelf";
import { findTools, GROUPS, type Tool, toolOf, toolsOf } from "../tools";
import PinButton from "../ui/PinButton.vue";

/**
 * Every tool, and one box for who does not want to look for it: words search,
 * and anything else that is pasted says itself which tools read it. What is in
 * the box is gone with the page.
 */
const router = useRouter();
const typed = ref("");
const box = ref<HTMLTextAreaElement | null>(null);
const at = ref(0);

interface Row {
  key: string;
  tool: Tool;
  title: string;
  detail: string;
  /** What goes along to the tool, if anything. */
  text?: string;
}

const offered = (suggestions: readonly Suggestion[]): Row[] =>
  suggestions.flatMap((s) => {
    const tool = toolOf(s.tool);
    return tool ? [{ key: `${s.what} ${s.tool}`, tool, title: s.act, detail: `in ${tool.title}`, text: s.text }] : [];
  });

/** The rows by what they are, in the order the keys go through them. */
const results = computed<{ title: string; rows: Row[] }[]>(() => {
  const text = typed.value.trim();
  if (!text) return [];
  const suggestions = detect(text);
  const kinds = [...new Set(suggestions.map((s) => s.what))].map((what, i) => ({ title: `${i ? "Or" : "Looks like"} ${what}`, rows: offered(suggestions.filter((s) => s.what === what)) }));
  const tools = text.includes("\n") ? [] : findTools(text).filter((tool) => !suggestions.some((s) => s.tool === tool.id)).map((tool): Row => ({ key: tool.id, tool, title: tool.title, detail: tool.hint }));
  const all = [...kinds, ...(tools.length ? [{ title: counted(tools.length), rows: tools }] : [])];
  return all.length ? all : [{ title: "No tool has this name. Use it as a text", rows: offered(asText(text)) }];
});
const counted = (n: number): string => (n === 1 ? "1 tool" : `${n} tools`);
const rows = computed(() => results.value.flatMap((g) => g.rows));
const current = computed(() => rows.value[at.value]);
watch(typed, () => {
  at.value = 0;
  void nextTick(fit);
});

/** As tall as what is in it, up to a point. */
function fit(): void {
  const el = box.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight + 2, 168)}px`;
}

function open(row: Row | undefined): void {
  if (!row) return;
  if (row.text) handOver(row.tool.id, row.text);
  void router.push(`/toolbox/${row.tool.id}`);
}

function move(by: number): void {
  const many = rows.value.length;
  if (!many) return;
  at.value = (at.value + by + many) % many;
  void nextTick(() => document.getElementById(`toolbox-row-${at.value}`)?.scrollIntoView?.({ block: "nearest" }));
}

function pressed(event: KeyboardEvent): void {
  // Enter also closes the candidates of a Chinese or Japanese keyboard.
  if (event.isComposing) return;
  if (event.key === "Enter" && !event.shiftKey) open(current.value);
  else if (event.key === "ArrowDown" && rows.value.length) move(1);
  else if (event.key === "ArrowUp" && rows.value.length) move(-1);
  else if (event.key === "Escape") typed.value = "";
  else return;
  event.preventDefault();
}

function clear(): void {
  typed.value = "";
  box.value?.focus();
}

/** Wherever the focus is, a paste is for the box. */
function pasted(event: ClipboardEvent): void {
  if ((event.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable=true], [role=dialog]")) return;
  const text = event.clipboardData?.getData("text/plain");
  if (!text?.trim()) return;
  event.preventDefault();
  typed.value = text;
  box.value?.focus();
}

const dispose = registerViewActions({
  find: () => {
    box.value?.focus();
    box.value?.select();
  },
});
onMounted(() => {
  box.value?.focus();
  window.addEventListener("paste", pasted);
});
onUnmounted(() => {
  window.removeEventListener("paste", pasted);
  dispose();
});

const shelves = computed(() => [
  { id: "pinned", title: "Pinned", tools: pinnedTools() },
  { id: "recent", title: "Recent", tools: recentTools() },
].filter((s) => s.tools.length));
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="All tools" docs="/guide/toolbox" />
    <main class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-5xl px-6 py-6">
        <div class="relative">
          <Search class="pointer-events-none absolute left-4 top-[17px] size-[18px] text-muted-foreground" aria-hidden="true" />
          <textarea
            ref="box"
            v-model="typed"
            rows="1"
            class="block h-[54px] w-full resize-none border border-input bg-card py-[14px] pl-12 pr-11 text-[15px] leading-6 placeholder:text-muted-foreground"
            :class="typed.includes('\n') ? 'font-mono !text-[13px]' : 'overflow-hidden'"
            placeholder="Search a tool, or paste anything"
            aria-label="Search a tool, or paste anything"
            role="combobox"
            aria-autocomplete="list"
            aria-controls="toolbox-results"
            :aria-expanded="rows.length > 0"
            :aria-activedescendant="current ? `toolbox-row-${at}` : undefined"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            data-testid="toolbox-box"
            @keydown="pressed"
          />
          <button v-if="typed" type="button" class="absolute right-3 top-[15px] grid size-6 place-items-center text-faint hover:text-foreground" aria-label="Clear" title="Clear (Esc)" @click="clear"><X class="size-4" /></button>
        </div>
        <p class="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock class="size-3 shrink-0" aria-hidden="true" />
          <template v-if="rows.length"><kbd class="border bg-card px-1 font-sans">↑</kbd><kbd class="border bg-card px-1 font-sans">↓</kbd> to choose, <kbd class="border bg-card px-1 font-sans">Enter</kbd> to open it{{ current?.text ? " with your text in it. It is read on this computer, and is not kept." : "." }}</template>
          <template v-else>A token, some JSON, a curl command, an address, a date, a hash: it is read on this computer, and is not kept.</template>
        </p>

        <div v-if="rows.length" id="toolbox-results" role="listbox" aria-label="What to open" class="mt-5 space-y-5" data-testid="toolbox-results">
          <section v-for="group in results" :key="group.title" role="group" :aria-label="group.title">
            <h3 class="mb-2 font-display text-[15px] font-semibold" data-testid="looks-like">{{ group.title }}</h3>
            <div class="divide-y border bg-card">
              <div
                v-for="row in group.rows"
                :id="`toolbox-row-${rows.indexOf(row)}`"
                :key="row.key"
                role="option"
                :aria-selected="row === current"
                class="flex min-h-12 cursor-pointer items-center gap-3 border-l-[3px] px-4 py-2"
                :class="row === current ? 'border-l-live bg-selected' : 'border-l-transparent'"
                :data-testid="`result-${row.tool.id}`"
                @mousemove="at = rows.indexOf(row)"
                @click="open(row)"
              >
                <component :is="row.tool.icon" class="size-4 shrink-0 text-brand" aria-hidden="true" />
                <span class="shrink-0 text-[13.5px] font-semibold">{{ row.title }}</span>
                <span class="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{{ row.detail }}</span>
                <CornerDownLeft v-if="row === current" class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </div>
            </div>
          </section>
        </div>

        <template v-else>
          <div v-if="shelves.length" class="mt-6 space-y-3" data-testid="shelves">
            <section v-for="shelf in shelves" :key="shelf.id" class="flex items-baseline gap-4" :data-testid="`shelf-${shelf.id}`">
              <h3 class="eyebrow w-14 shrink-0">{{ shelf.title }}</h3>
              <ul class="flex min-w-0 flex-1 flex-wrap gap-2">
                <li v-for="tool in shelf.tools" :key="tool.id">
                  <RouterLink :to="`/toolbox/${tool.id}`" class="flex h-9 items-center gap-2 border bg-card px-3 text-[13px] font-medium transition-colors hover:border-brand/60 hover:bg-selected" :title="tool.hint">
                    <component :is="tool.icon" class="size-4 shrink-0 text-brand" aria-hidden="true" />{{ tool.title }}
                  </RouterLink>
                </li>
              </ul>
            </section>
          </div>
          <section v-for="group in GROUPS" :key="group.id" class="mt-7">
            <h3 class="mb-3 font-display text-[15px] font-semibold">{{ group.title }}</h3>
            <ul class="-mb-px -mr-px grid grid-cols-1 overflow-hidden border-l border-t sm:grid-cols-2 xl:grid-cols-3">
              <li v-for="tool in toolsOf(group.id)" :key="tool.id" class="group/card relative border-b border-r bg-card">
                <RouterLink :to="`/toolbox/${tool.id}`" class="flex h-full gap-3 py-3.5 pl-4 pr-12 transition-colors hover:bg-muted focus-visible:outline-offset-[-2px]" :data-testid="`tool-${tool.id}`">
                  <component :is="tool.icon" class="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                  <span class="min-w-0">
                    <span class="block text-[13.5px] font-semibold">{{ tool.title }}</span>
                    <span class="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{{ tool.hint }}</span>
                  </span>
                </RouterLink>
                <PinButton :tool="tool" class="absolute right-2 top-2" :class="isPinned(tool.id) ? '' : 'opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100'" />
              </li>
            </ul>
          </section>
        </template>
      </div>
    </main>
  </div>
</template>
