<script setup lang="ts">
import { ArrowLeftRight, FileQuestion, Plus, SearchX, Trash2 } from "lucide-vue-next";
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { matchChord } from "@/lib/shortcuts/chord";
import { isMac } from "@/lib/shortcuts/platform";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import { copyField, mainField, trashItems } from "../actions";
import { vaultRestoreItems, type ItemKind, type ItemSummary } from "../api";
import BulkPanel from "../components/BulkPanel.vue";
import ItemDetail from "../components/ItemDetail.vue";
import ItemEditor from "../components/ItemEditor.vue";
import ItemsList from "../components/ItemsList.vue";
import ListTools from "../components/ListTools.vue";
import MoveDialog from "../components/MoveDialog.vue";
import NewButton from "../components/NewButton.vue";
import PurgeDialog from "../components/PurgeDialog.vue";
import { useItemKeys } from "../itemKeys";
import { canConnect, connectTo } from "../connect";
import { KINDS } from "../kinds";
import { filterItems, hasFilters, NO_FILTERS, range, searchItems, sectionItems, sortItems, type ListFilters } from "../lists";
import { listState, setSort } from "../listState";
import { sectionOf } from "../sections";
import { useItemRoute } from "../useItemRoute";
import { useVault } from "../useVault";
import VaultGate from "../VaultGate.vue";

/**
 * Every list of the vault: the items on the left, the open one on the right,
 * where it is also made and changed.
 */
const route = useRoute();
const router = useRouter();
const toast = useToast();
const { open, projects, items, trash, refresh } = useVault();
const { itemId, editing, creating, show, edit, create } = useItemRoute();

const facts = computed(() => sectionOf(route.params.section));
const trashed = computed(() => facts.value.section === "trash");
const state = computed(() => listState(facts.value.section));
const filters = computed(() => state.value.filters);
const byId = computed(() => new Map(projects.value.map((p) => [p.id, p])));

const base = computed(() => sectionItems(trashed.value ? trash.value : items.value, facts.value.section));
const shown = computed(() => {
  const found = filterItems(base.value, filters.value);
  const sorted = facts.value.section === "recent" ? found : sortItems(found, state.value.sort);
  return searchItems(sorted, filters.value.text, byId.value);
});

/** The item on the right: the one of the address, or the one last looked at,
 *  or the first. */
const currentId = computed(() => {
  if (creating.value) return null;
  if (itemId.value) return itemId.value;
  const last = state.value.current;
  return shown.value.find((i) => i.id === last)?.id ?? shown.value[0]?.id ?? null;
});
const current = computed(() => base.value.find((i) => i.id === currentId.value) ?? null);
const busy = computed(() => editing.value || creating.value !== null);

const ticked = ref<ReadonlySet<string>>(new Set());
const tickedItems = computed(() => shown.value.filter((i) => ticked.value.has(i.id)));
/** Where a Shift-click starts from. */
let anchor: string | null = null;

const clearFilters = (): void => void Object.assign(filters.value, NO_FILTERS);

/** A link can lead to an item this list hides, or that is in another list. */
watch(
  [itemId, () => facts.value.section, open, items],
  () => {
    const id = itemId.value;
    if (!id || !open.value) return;
    if (base.value.some((i) => i.id === id)) {
      if (id !== state.value.current && !shown.value.some((i) => i.id === id)) clearFilters();
      state.value.current = id;
    } else if (trash.value.some((i) => i.id === id)) {
      void router.replace({ path: "/vault/trash", query: { item: id } });
    } else if (items.value.some((i) => i.id === id)) {
      void router.replace({ path: "/vault", query: route.query });
    }
  },
  { immediate: true },
);
watch(
  () => facts.value.section,
  () => (ticked.value = new Set()),
);

function onFilter(part: Partial<ListFilters>): void {
  Object.assign(filters.value, part);
  if (busy.value || !itemId.value) return;
  const searched = !!part.text;
  if (searched) state.value.current = null;
  if (searched || !shown.value.some((i) => i.id === itemId.value)) void show(null);
}

function tick(id: string): void {
  const next = new Set(tickedItems.value.map((i) => i.id));
  if (!next.delete(id)) next.add(id);
  anchor = id;
  ticked.value = next;
}
function tickToo(id: string): void {
  if (!ticked.value.size && currentId.value && currentId.value !== id) ticked.value = new Set([currentId.value]);
  tick(id);
}
function tickTo(id: string): void {
  const ids = shown.value.map((i) => i.id);
  ticked.value = new Set([...ticked.value, ...range(ids, anchor ?? currentId.value ?? id, id)]);
}
const untick = (): void => {
  ticked.value = new Set();
  anchor = null;
};

const tools = ref<InstanceType<typeof ListTools> | null>(null);
const list = ref<InstanceType<typeof ItemsList> | null>(null);

function step(by: number): void {
  const ids = shown.value.map((i) => i.id);
  if (!ids.length) return;
  const at = ids.indexOf(currentId.value ?? "");
  const next = at < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, at + by));
  if (ids[next] !== itemId.value) void show(ids[next]);
}

function mainAction(item: ItemSummary): void {
  if (trashed.value) return;
  const field = mainField(item.kind);
  if (canConnect(item.kind)) connectTo(item, router);
  else if (field) void copyField(item.id, field.key, field.label);
}

function listKeys(event: KeyboardEvent, typing: boolean): boolean {
  const target = event.target as HTMLElement;
  const searching = target.dataset?.testid === "search-items";
  if (event.key === "Escape" && ticked.value.size) {
    untick();
    return true;
  }
  if (busy.value || (typing && !searching)) return false;
  if (!typing && matchChord(event, { mod: true, key: "a" }, isMac())) {
    ticked.value = new Set(shown.value.map((i) => i.id));
    return true;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    step(event.key === "ArrowDown" ? 1 : -1);
    return true;
  }
  if (event.key === "Enter" && current.value && !target.closest("button, a, select")) {
    mainAction(current.value);
    return true;
  }
  return false;
}

const moving = ref<ItemSummary[]>([]);
const moveOpen = ref(false);
function move(which: readonly ItemSummary[]): void {
  moving.value = [...which];
  moveOpen.value = moving.value.length > 0;
}

/** After an item leaves the list, the next one takes its place. */
function nextAfter(gone: readonly ItemSummary[]): string | null {
  const out = new Set(gone.map((i) => i.id));
  const at = shown.value.findIndex((i) => out.has(i.id));
  const rest = shown.value.filter((i) => !out.has(i.id));
  return rest[Math.min(Math.max(at, 0), rest.length - 1)]?.id ?? null;
}

async function throwAway(which: readonly ItemSummary[]): Promise<void> {
  const next = nextAfter(which);
  if (!(await trashItems(which))) return;
  untick();
  await show(next);
}

async function restore(item: ItemSummary): Promise<void> {
  const next = nextAfter([item]);
  try {
    await show(next);
    await vaultRestoreItems([item.id]);
    await refresh();
    toast.success(`${item.name} is back in the vault`);
  } catch (e) {
    toast.error("Couldn't put it back", (e as IpcError).message);
  }
}

const purging = ref<ItemSummary[] | null>(null);
const purgeOpen = ref(false);
function purge(which: ItemSummary[] | null): void {
  purging.value = which;
  purgeOpen.value = true;
}
async function purged(): Promise<void> {
  untick();
  await show(null);
}

useItemKeys({
  item: () => (busy.value || ticked.value.size ? null : current.value),
  edit: () => current.value && void edit(current.value.id),
  move: () => current.value && move([current.value]),
  trash: () => current.value && void throwAway([current.value]),
  other: listKeys,
});

const place = computed(() => ({
  project_id: filters.value.project || null,
  folder: filters.value.folder ?? "",
}));
async function saved(id: string): Promise<void> {
  await show(id);
  await nextTick();
  list.value?.focus();
}
async function newItem(kind: ItemKind): Promise<void> {
  untick();
  await create(kind);
}

onUnmounted(
  registerViewActions({
    find: () => tools.value?.focus(),
    create: () => open.value && !trashed.value && void newItem(facts.value.kind ?? "login"),
    refresh: () => void refresh(),
  }),
);

const nothing = computed(() => base.value.length === 0 && creating.value === null);
const elsewhere = computed(() =>
  facts.value.section === "all" || trashed.value || !filters.value.text
    ? 0
    : searchItems(items.value, filters.value.text, byId.value).length,
);
async function searchEverywhere(): Promise<void> {
  Object.assign(listState("all").filters, NO_FILTERS, { text: filters.value.text });
  await router.push("/vault");
}
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader :title="facts.title">
      <template v-if="open" #actions>
        <Button v-if="trashed && trash.length" variant="outline" size="sm" data-testid="empty-trash" @click="purge(null)"
          ><Trash2 /> Empty the trash…</Button
        >
        <NewButton v-else-if="!trashed && !nothing" :kind="facts.kind" @create="newItem" />
      </template>
    </PageHeader>
    <VaultGate>
      <EmptyState v-if="nothing" page :icon="facts.icon" :title="facts.empty.title" :description="facts.empty.text">
        <div v-if="facts.kind || facts.section === 'all'" class="flex gap-2">
          <Button data-testid="first-item" @click="newItem(facts.kind ?? 'login')"
            ><Plus /> New {{ KINDS[facts.kind ?? "login"].one }}</Button
          >
          <Button v-if="facts.section === 'all'" variant="outline" @click="router.push('/vault/transfer')"
            ><ArrowLeftRight /> Import…</Button
          >
        </div>
        <Button v-else-if="facts.section === 'favourites' || facts.section === 'recent'" variant="outline" @click="router.push('/vault')"
          >Show all items</Button
        >
      </EmptyState>
      <div v-else class="flex min-h-0 flex-1">
        <section class="flex w-[264px] shrink-0 flex-col border-r lg:w-[312px] xl:w-[356px]" :aria-label="facts.title">
          <ListTools
            ref="tools"
            :filters="filters"
            :sort="state.sort"
            :items="base"
            :kind="facts.kind"
            :fixed-order="facts.section === 'recent'"
            @filter="onFilter"
            @sort="setSort"
          />
          <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
            <ItemsList
              v-if="shown.length"
              ref="list"
              :items="shown"
              :current="currentId"
              :ticked="ticked"
              :projects="byId"
              :with-project="filters.project === null"
              :label="facts.title"
              @open="show"
              @tick="tick"
              @tick-too="tickToo"
              @tick-to="tickTo"
              @act="mainAction"
            />
            <div v-else-if="base.length" class="px-5 py-10 text-center" data-testid="no-match">
              <SearchX class="mx-auto size-6 text-faint" aria-hidden="true" />
              <p class="mt-3 text-[13.5px] font-medium">
                {{ filters.text ? `Nothing here matches “${filters.text}”` : "Nothing here matches these filters" }}
              </p>
              <div class="mt-3 flex flex-col items-center gap-1">
                <Button v-if="elsewhere" variant="outline" size="sm" @click="searchEverywhere"
                  >Show {{ elsewhere }} in all items</Button
                >
                <Button variant="ghost" size="sm" @click="clearFilters">{{
                  filters.text && !hasFilters(filters) ? "Clear the search" : "Show everything"
                }}</Button>
              </div>
            </div>
          </div>
        </section>

        <section class="min-w-0 flex-1" aria-label="Item">
          <BulkPanel
            v-if="tickedItems.length && !busy"
            :items="tickedItems"
            :trashed="trashed"
            @clear="untick"
            @move="move(tickedItems)"
            @trash="throwAway(tickedItems)"
            @purge="purge(tickedItems)"
          />
          <ItemEditor
            v-else-if="creating"
            key="new"
            :id="null"
            :kind="creating"
            :place="place"
            @kind="create"
            @saved="saved"
            @cancel="show(null)"
          />
          <ItemEditor
            v-else-if="editing && current && !trashed"
            :id="current.id"
            :key="`edit-${current.id}`"
            :kind="current.kind"
            @saved="saved"
            @cancel="show(current.id)"
          />
          <ItemDetail
            v-else-if="current"
            :item="current"
            @edit="edit(current.id)"
            @move="move([current])"
            @trash="throwAway([current])"
            @restore="restore(current)"
            @purge="purge([current])"
          />
          <div v-else-if="itemId" class="flex h-full">
            <EmptyState
              page
              :icon="FileQuestion"
              title="This item is not in the vault"
              description="It may have been deleted for good, or replaced by an import."
            >
              <Button variant="outline" @click="show(null)">Show the list</Button>
            </EmptyState>
          </div>
        </section>
      </div>
      <MoveDialog v-model:open="moveOpen" :items="moving" @moved="untick" />
      <PurgeDialog v-model:open="purgeOpen" :items="purging" @done="purged" />
    </VaultGate>
  </div>
</template>
