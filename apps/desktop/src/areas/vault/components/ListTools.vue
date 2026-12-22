<script setup lang="ts">
import { ArrowDownUp, Check, ListFilter, Search, X } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import type { ItemKind, ItemSummary } from "../api";
import { KIND_ORDER, KINDS } from "../kinds";
import { foldersOf, tagsOf, type ListFilters, type Sort } from "../lists";
import { useVault } from "../useVault";

/** Search, filters and order of a list. What filters it shows, so an item that
 *  is missing is never a mystery. */
const props = defineProps<{
  filters: ListFilters;
  sort: Sort;
  /** The items before the filters, for their choices. */
  items: readonly ItemSummary[];
  /** The kind the page is about, which it cannot filter by. */
  kind: ItemKind | null;
  /** A list with an order of its own. */
  fixedOrder?: boolean;
}>();
const emit = defineEmits<{ filter: [Partial<ListFilters>]; sort: [Sort] }>();

const { projects } = useVault();
const input = ref<HTMLInputElement | null>(null);

const SORTS: { value: Sort; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "used", label: "Last used" },
  { value: "changed", label: "Last changed" },
  { value: "created", label: "Newest" },
];

const kinds = computed(() => (props.kind ? [] : KIND_ORDER.filter((kind) => props.items.some((i) => i.kind === kind))));
const projectChoices = computed(() => {
  const used = new Set(props.items.map((i) => i.project_id ?? ""));
  const found = projects.value.filter((p) => used.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
  return used.has("") && found.length ? [...found, { id: "", name: "No project" }] : found;
});
const folders = computed(() =>
  props.filters.project === null ? [] : foldersOf(props.items, props.filters.project || null),
);
const tags = computed(() => tagsOf(props.items));
const canFilter = computed(() => kinds.value.length > 1 || projectChoices.value.length > 1 || tags.value.length > 0);

const chips = computed(() => {
  const { kind, project, folder, tag } = props.filters;
  const out: { key: string; text: string; off: Partial<ListFilters> }[] = [];
  if (kind) out.push({ key: "kind", text: KINDS[kind].many, off: { kind: null } });
  if (project !== null) {
    const name = project ? (projects.value.find((p) => p.id === project)?.name ?? "") : "No project";
    out.push({ key: "project", text: name, off: { project: null, folder: null } });
  }
  if (folder !== null) out.push({ key: "folder", text: folder, off: { folder: null } });
  if (tag !== null) out.push({ key: "tag", text: tag, off: { tag: null } });
  return out;
});

function onEscape(event: KeyboardEvent): void {
  if (!props.filters.text) {
    input.value?.blur();
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  emit("filter", { text: "" });
}

defineExpose({ focus: () => (input.value?.focus(), input.value?.select()) });
</script>

<template>
  <div class="shrink-0 border-b">
    <div class="flex h-[47px] items-center gap-1 px-2">
      <div class="relative min-w-0 flex-1">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <input
          ref="input"
          type="text"
          :value="filters.text"
          placeholder="Search"
          aria-label="Search items"
          spellcheck="false"
          autocomplete="off"
          class="h-8 w-full border bg-muted pl-8 pr-8 text-[13px] outline-none placeholder:text-faint focus-visible:border-ring"
          data-testid="search-items"
          @input="emit('filter', { text: ($event.target as HTMLInputElement).value })"
          @keydown.esc="onEscape"
        />
        <button
          v-if="filters.text"
          type="button"
          class="absolute right-0 top-0 grid size-8 place-items-center text-faint hover:text-foreground"
          aria-label="Clear the search"
          @click="emit('filter', { text: '' })"
        >
          <X class="size-3.5" />
        </button>
      </div>
      <DropdownMenu v-if="canFilter">
        <DropdownMenuTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="size-8"
            :class="chips.length ? 'text-brand' : 'text-muted-foreground'"
            aria-label="Filter"
            title="Filter"
            data-testid="filter-menu"
            ><ListFilter
          /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-52">
          <DropdownMenuSub v-if="kinds.length > 1">
            <DropdownMenuSubTrigger>Kind</DropdownMenuSubTrigger>
            <DropdownMenuSubContent class="w-52">
              <DropdownMenuItem v-for="kind in kinds" :key="kind" @select="emit('filter', { kind })">
                <component :is="KINDS[kind].icon" class="size-4 text-muted-foreground" />
                {{ KINDS[kind].many }}
                <Check v-if="filters.kind === kind" class="ml-auto size-4 text-brand" />
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub v-if="projectChoices.length > 1">
            <DropdownMenuSubTrigger>Project</DropdownMenuSubTrigger>
            <DropdownMenuSubContent class="scrollbar-slim max-h-[340px] w-56 overflow-y-auto">
              <DropdownMenuItem
                v-for="project in projectChoices"
                :key="project.id"
                @select="emit('filter', { project: project.id, folder: null })"
              >
                <span class="truncate" :class="!project.id && 'text-muted-foreground'">{{ project.name }}</span>
                <Check v-if="filters.project === project.id" class="ml-auto size-4 shrink-0 text-brand" />
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub v-if="folders.length">
            <DropdownMenuSubTrigger>Folder</DropdownMenuSubTrigger>
            <DropdownMenuSubContent class="scrollbar-slim max-h-[340px] w-56 overflow-y-auto">
              <DropdownMenuItem v-for="folder in folders" :key="folder" @select="emit('filter', { folder })">
                <span class="truncate">{{ folder }}</span>
                <Check v-if="filters.folder === folder" class="ml-auto size-4 shrink-0 text-brand" />
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub v-if="tags.length">
            <DropdownMenuSubTrigger>Tag</DropdownMenuSubTrigger>
            <DropdownMenuSubContent class="scrollbar-slim max-h-[340px] w-52 overflow-y-auto">
              <DropdownMenuItem v-for="tag in tags" :key="tag" @select="emit('filter', { tag })">
                <span class="truncate">{{ tag }}</span>
                <Check v-if="filters.tag === tag" class="ml-auto size-4 shrink-0 text-brand" />
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <template v-if="chips.length">
            <DropdownMenuSeparator />
            <DropdownMenuItem @select="emit('filter', { kind: null, project: null, folder: null, tag: null })"
              >Show everything</DropdownMenuItem
            >
          </template>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu v-if="!fixedOrder">
        <DropdownMenuTrigger as-child>
          <Button variant="ghost" size="icon" class="size-8 text-muted-foreground" aria-label="Order" title="Order"
            ><ArrowDownUp
          /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-44">
          <DropdownMenuItem v-for="option in SORTS" :key="option.value" @select="emit('sort', option.value)">
            {{ option.label }}
            <Check v-if="sort === option.value" class="ml-auto size-4 text-brand" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <ul v-if="chips.length" class="flex flex-wrap gap-1.5 px-2 pb-2.5" aria-label="Filters">
      <li v-for="chip in chips" :key="chip.key" class="flex h-6 min-w-0 items-center border border-brand/45 bg-selected pl-2 text-xs">
        <span class="truncate">{{ chip.text }}</span>
        <button
          type="button"
          class="grid size-6 shrink-0 place-items-center text-muted-foreground hover:text-foreground"
          :aria-label="`Stop filtering by ${chip.text}`"
          @click="emit('filter', chip.off)"
        >
          <X class="size-3" />
        </button>
      </li>
    </ul>
  </div>
</template>
