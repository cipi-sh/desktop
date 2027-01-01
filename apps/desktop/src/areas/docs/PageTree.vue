<script setup lang="ts">
import { ArrowRightLeft, ChevronRight, Ellipsis, FilePlus2, House, Lock, PencilLine, Plus, Trash2 } from "lucide-vue-next";
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toastOnError } from "@/lib/toastActions";

import { above, flat, lastOf, type Leaf } from "./lib/tree";
import { useDocsStore } from "./store";
import { asked, useProjectDocs } from "./useDocs";

/** The pages of a project. They are moved by dragging, or from their menu. */
const props = defineProps<{ site: string; current: string | null }>();
const emit = defineEmits<{ open: [id: string] }>();
const { home, tree, byId, git, open: changed, groups } = useProjectDocs(() => props.site);
const store = useDocsStore();

// ── what is unfolded ──
const KEY = computed(() => `cipi.docs.open.${props.site}`);
const unfolded = ref(new Set<string>());
watch(KEY, (key) => (unfolded.value = new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[])), { immediate: true });
function fold(id: string, on = !unfolded.value.has(id)): void {
  const next = new Set(unfolded.value);
  if (on) next.add(id);
  else next.delete(id);
  unfolded.value = next;
  localStorage.setItem(KEY.value, JSON.stringify([...next]));
}
watch(() => [props.current, byId.value.size] as const, ([now]) => {
  if (!now) return;
  if (now.startsWith("~/")) {
    const group = groups.value.find((g) => g.pages.some((p) => p.id === now));
    if (group) fold(`~${group.name}`, true);
  } else for (let id = above(now); id; id = above(id)) if (!unfolded.value.has(id)) fold(id, true);
}, { immediate: true });
const rows = computed(() => flat(tree.value).filter((l) => {
  for (let id = above(l.id); id; id = above(id)) if (!unfolded.value.has(id)) return false;
  return true;
}));
const mark = (l: Leaf): { tone: string; says: string } | null => {
  if (!l.file) return null;
  if (git.value?.behind[l.file]) return { tone: "bg-warning", says: "The code it talks about changed since" };
  return changed.value.has(l.file) ? { tone: "bg-live", says: "Not committed yet" } : null;
};

// ── by dragging ──
const drag = reactive<{ id: string | null; x: number; y: number; over: string | null; where: "before" | "after" | "in" }>({ id: null, x: 0, y: 0, over: null, where: "in" });
let end: (() => void) | null = null;
function down(event: PointerEvent, leaf: Leaf): void {
  if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
  const [x, y] = [event.clientX, event.clientY];
  const move = (e: PointerEvent): void => {
    if (!drag.id && Math.hypot(e.clientX - x, e.clientY - y) < 6) return;
    Object.assign(drag, { id: leaf.id, x: e.clientX, y: e.clientY, over: null });
    const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-page]");
    const over = row?.dataset.page;
    if (!row || !over || over === leaf.id || over.startsWith(`${leaf.id}/`)) return;
    const box = row.getBoundingClientRect();
    const at = (e.clientY - box.top) / box.height;
    Object.assign(drag, { over, where: at < 0.28 ? "before" : at > 0.72 ? "after" : "in" });
  };
  const up = (): void => {
    const { id, over, where } = drag;
    end?.();
    if (!id) return;
    const hush = (e: Event): void => (e.stopPropagation(), e.preventDefault());
    window.addEventListener("click", hush, true);
    setTimeout(() => window.removeEventListener("click", hush, true), 50);
    if (over) void drop(leaf, over, where);
  };
  const key = (e: KeyboardEvent): void => void (e.key === "Escape" && end?.());
  end = () => {
    for (const [name, run] of [["pointermove", move], ["pointerup", up], ["pointercancel", end!], ["keydown", key]] as [string, EventListener][]) window.removeEventListener(name, run, true);
    Object.assign(drag, { id: null, over: null });
    end = null;
  };
  for (const [name, run] of [["pointermove", move], ["pointerup", up], ["pointercancel", end], ["keydown", key]] as [string, EventListener][]) window.addEventListener(name, run, true);
}
onBeforeUnmount(() => end?.());
async function drop(leaf: Leaf, over: string, where: "before" | "after" | "in"): Promise<void> {
  const to = where === "in" ? over : above(over);
  const beside = (to ? byId.value.get(to)?.children : tree.value)?.filter((l) => l.id !== leaf.id) ?? [];
  const at = beside.findIndex((l) => l.id === over) + (where === "after" ? 1 : 0);
  const before = where === "in" ? null : beside[at] ? lastOf(beside[at]!.id) : null;
  await toastOnError("Couldn't move it", async () => {
    const id = await store.move(props.site, leaf, to, lastOf(leaf.id), before);
    if (where === "in") fold(to, true);
    const now = props.current;
    if (now === leaf.id || now?.startsWith(`${leaf.id}/`)) emit("open", id + now.slice(leaf.id.length));
  });
}
const ROW = "group relative flex h-8 items-center border-l-[3px] border-transparent pr-1.5 text-[13.5px] hover:bg-accent/60";
const HERE = "!border-live bg-selected font-medium !text-foreground";
const SMALL = "grid size-6 shrink-0 place-items-center text-faint opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100";
</script>

<template>
  <div class="select-none pb-3" data-testid="page-tree">
    <div :class="[ROW, current === '' ? HERE : 'text-muted-foreground']">
      <button type="button" class="flex h-full min-w-0 flex-1 items-center gap-2 pl-[17px] text-left" data-testid="page-home" @click="emit('open', '')"><House class="size-3.5 shrink-0 text-faint" /><span class="truncate">{{ home?.title ?? "Home" }}</span><span v-if="home && mark(home)" class="size-1.5 shrink-0" :class="mark(home)!.tone" :title="mark(home)!.says" /></button>
      <button type="button" :class="[SMALL, '!opacity-100']" aria-label="New page" title="New page" data-testid="page-new" @click="asked = { what: 'new', parent: '' }"><Plus class="size-3.5" /></button>
    </div>
    <div v-for="l in rows" :key="l.id" :data-page="l.id" :class="[ROW, current === l.id ? HERE : 'text-muted-foreground', drag.id === l.id && 'opacity-40', drag.over === l.id && drag.where === 'in' && 'bg-selected outline outline-1 -outline-offset-1 outline-brand']" @pointerdown="down($event, l)">
      <span v-if="drag.over === l.id && drag.where !== 'in'" class="pointer-events-none absolute right-2 h-0.5 bg-brand" :class="drag.where === 'before' ? '-top-px' : '-bottom-px'" :style="{ left: `${17 + l.depth * 14}px` }" />
      <span class="shrink-0" :style="{ width: `${l.depth * 14 + 2}px` }" />
      <button v-if="l.children.length" type="button" class="grid size-5 shrink-0 place-items-center text-faint hover:text-foreground" :aria-label="`${unfolded.has(l.id) ? 'Fold' : 'Unfold'} ${l.title}`" :aria-expanded="unfolded.has(l.id)" @click="fold(l.id)"><ChevronRight class="size-3.5 transition-transform" :class="unfolded.has(l.id) && 'rotate-90'" /></button>
      <span v-else class="w-5 shrink-0" />
      <a class="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 outline-offset-[-2px]" tabindex="0" :title="l.title" draggable="false" @click="emit('open', l.id)" @keydown.enter="emit('open', l.id)"><span class="truncate">{{ l.title }}</span><span v-if="mark(l)" class="size-1.5 shrink-0" :class="mark(l)!.tone" :title="mark(l)!.says" /></a>
      <DropdownMenu>
        <DropdownMenuTrigger as-child><button type="button" :class="SMALL" :aria-label="`More on ${l.title}`" title="More"><Ellipsis class="size-3.5" /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-52">
          <DropdownMenuItem class="text-[13px]" @select="asked = { what: 'new', parent: l.id }"><FilePlus2 class="size-3.5" />New page under it</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="text-[13px]" @select="asked = { what: 'rename', leaf: l }"><PencilLine class="size-3.5" />Rename…</DropdownMenuItem>
          <DropdownMenuItem class="text-[13px]" @select="asked = { what: 'move', leaf: l }"><ArrowRightLeft class="size-3.5" />Move…</DropdownMenuItem>
          <DropdownMenuItem class="text-[13px] text-destructive" @select="asked = { what: 'delete', leaf: l }"><Trash2 class="size-3.5" />Delete…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" :class="SMALL" :aria-label="`New page under ${l.title}`" title="New page under it" @click="asked = { what: 'new', parent: l.id }"><Plus class="size-3.5" /></button>
    </div>
    <div v-for="g in groups" :key="g.name" class="mt-4">
      <button type="button" class="flex h-7 w-full items-center gap-1.5 pl-[5px] pr-3 text-left" :aria-expanded="unfolded.has(`~${g.name}`)" :title="g.name === 'In the project' ? 'Kept elsewhere in the project. Here only to read.' : `Written by the commands of ${g.name}. Here only to read.`" @click="fold(`~${g.name}`)"><ChevronRight class="size-3.5 shrink-0 text-faint transition-transform" :class="unfolded.has(`~${g.name}`) && 'rotate-90'" /><span class="eyebrow flex-1 truncate">{{ g.name }}</span><Lock class="size-3 text-faint" /><span class="font-mono text-[11px] text-faint">{{ g.pages.length }}</span></button>
      <template v-if="unfolded.has(`~${g.name}`)">
        <button v-for="p in g.pages" :key="p.id" type="button" :class="[ROW, 'w-full pl-[19px] text-left', current === p.id ? HERE : 'text-muted-foreground']" :title="p.path" @click="emit('open', p.id)"><span class="truncate">{{ p.title }}</span></button>
      </template>
    </div>
    <Teleport to="body"><p v-if="drag.id" class="pointer-events-none fixed z-50 max-w-[240px] truncate border border-brand bg-card px-2.5 py-1 text-[13px]" :style="{ left: `${drag.x + 12}px`, top: `${drag.y + 8}px` }">{{ byId.get(drag.id)?.title }}</p></Teleport>
  </div>
</template>
