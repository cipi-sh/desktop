<script setup lang="ts">
import { Download, Ellipsis, Folder, FolderX, Pencil, Plus, Search, SearchX, Trash2, X } from "lucide-vue-next";
import { computed, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import InspectorFrame from "@/components/ui/InspectorFrame.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useWideLayout } from "@/composables/useWideLayout";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import { trashItems } from "../actions";
import ItemDetail from "../components/ItemDetail.vue";
import ItemEditor from "../components/ItemEditor.vue";
import MoveDialog from "../components/MoveDialog.vue";
import NewButton from "../components/NewButton.vue";
import ProjectNotes from "../components/ProjectNotes.vue";
import ProjectRow from "../components/ProjectRow.vue";
import RemoveProjectDialog from "../components/RemoveProjectDialog.vue";
import { ITEM_DRAWER, useItemKeys } from "../itemKeys";
import { KIND_ORDER, KINDS } from "../kinds";
import { filterItems, foldersOf, NO_FILTERS, searchItems } from "../lists";
import { projectParts, projectToRename } from "../projects";
import { useUnsaved } from "../unsaved";
import { useItemRoute } from "../useItemRoute";
import { useVault } from "../useVault";
import VaultGate from "../VaultGate.vue";

/**
 * Everything of one project on one page: its servers and databases to connect
 * to, its passwords to copy, its notes. An item opens beside it.
 */
const route = useRoute();
const router = useRouter();
const wide = useWideLayout();
const { open, projects, items, refresh } = useVault();
const { mayLeave } = useUnsaved();
const { itemId, editing, creating, show, edit, create } = useItemRoute();

const project = computed(() => projects.value.find((p) => p.id === route.params.projectId) ?? null);
const all = computed(() => items.value.filter((i) => i.project_id === route.params.projectId));

const ALL = "all";
const folder = ref(ALL);
const text = ref("");
const search = ref<HTMLInputElement | null>(null);
watch(
  () => route.params.projectId,
  () => {
    folder.value = ALL;
    text.value = "";
  },
);
const folders = computed(() => (project.value ? foldersOf(all.value, project.value.id) : []));
const chips = computed(() => [
  { key: ALL, label: "Everything", count: all.value.length },
  ...folders.value.map((name) => ({
    key: `in:${name}`,
    label: name,
    count: filterItems(all.value, { ...NO_FILTERS, folder: name }).length,
  })),
]);
const inFolder = computed(() => (folder.value === ALL ? null : folder.value.slice(3)));
const shown = computed(() =>
  searchItems(filterItems(all.value, { ...NO_FILTERS, folder: inFolder.value }), text.value, new Map()),
);
const parts = computed(() => projectParts(shown.value));
const names = computed(() => new Map(items.value.map((i) => [i.id, i.name])));

const current = computed(() => (creating.value ? null : (all.value.find((i) => i.id === itemId.value) ?? null)));
const beside = computed(() => current.value !== null || creating.value !== null);
const connections = computed(() => parts.value.filter((p) => p.kind === "ssh" || p.kind === "database"));
const others = computed(() => parts.value.filter((p) => p.kind !== "ssh" && p.kind !== "database"));
const groups = computed(() => [connections.value, others.value].filter((g) => g.length > 0));

/** An item that moved to another project, or a link to one, opens in the list. */
watch(
  [itemId, open, items],
  () => {
    const id = itemId.value;
    if (id && open.value && items.value.length && !all.value.some((i) => i.id === id)) void show(null);
  },
  { immediate: true },
);

async function close(): Promise<void> {
  if (await mayLeave()) await show(null);
}

const moveOpen = ref(false);
const removeOpen = ref(false);

useItemKeys({
  item: () => (editing.value || creating.value ? null : current.value),
  edit: () => current.value && void edit(current.value.id),
  move: () => (moveOpen.value = current.value !== null),
  trash: () => current.value && void trashItems([current.value]),
  other: (event) => {
    if (event.key !== "Escape" || !wide.value || !current.value || editing.value) return false;
    void show(null);
    return true;
  },
});

onUnmounted(
  registerViewActions({
    find: () => search.value?.focus(),
    create: () => open.value && project.value && void create("login"),
    refresh: () => void refresh(),
  }),
);
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader :title="project?.name ?? 'Project'">
      <template v-if="open && project" #actions>
        <NewButton v-if="all.length" @create="create" />
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button variant="outline" size="icon" class="size-8" aria-label="Actions for the project"><Ellipsis /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-52" @close-auto-focus.prevent>
            <DropdownMenuItem @select="projectToRename = project.id">
              <Pencil class="size-4 text-muted-foreground" /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem @select="router.push({ path: '/vault/transfer', query: { project: project.id } })">
              <Download class="size-4 text-muted-foreground" /> Export…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem class="text-destructive focus:text-destructive" @select="removeOpen = true">
              <Trash2 class="size-4" /> Delete the project…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </template>
    </PageHeader>
    <VaultGate>
      <EmptyState
        v-if="!project"
        page
        :icon="FolderX"
        title="This project is not in the vault"
        description="It was deleted, or replaced by an import."
      >
        <Button variant="outline" @click="router.push('/vault')">Show all items</Button>
      </EmptyState>
      <div v-else class="flex min-h-0 flex-1">
        <div class="scrollbar-slim min-w-0 flex-1 overflow-y-auto">
          <div class="mx-auto max-w-[1180px] space-y-6 px-6 py-6">
            <ProjectNotes :project="project" />

            <section v-if="!all.length" class="border border-dashed px-6 py-10 text-center" data-testid="project-empty">
              <Folder class="mx-auto size-6 text-brand" aria-hidden="true" />
              <h3 class="mt-3 text-base font-semibold">Nothing in this project yet</h3>
              <p class="mx-auto mt-1 max-w-md text-[13.5px] leading-relaxed text-muted-foreground">
                Gather here what the job needs: its servers, its databases and the passwords around them. Existing items can
                be moved in from any list.
              </p>
              <div class="mx-auto mt-5 flex max-w-md flex-wrap justify-center gap-2">
                <Button v-for="kind in KIND_ORDER" :key="kind" variant="outline" size="sm" @click="create(kind)">
                  <component :is="KINDS[kind].icon" /> <span class="first-letter:uppercase">{{ KINDS[kind].one }}</span>
                </Button>
              </div>
            </section>

            <template v-else>
              <div class="flex flex-wrap items-center gap-3">
                <div class="relative w-60">
                  <Search
                    class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint"
                    aria-hidden="true"
                  />
                  <input
                    ref="search"
                    v-model="text"
                    type="text"
                    placeholder="Search in this project"
                    aria-label="Search in this project"
                    spellcheck="false"
                    autocomplete="off"
                    class="h-8 w-full border bg-muted pl-8 pr-8 text-[13px] outline-none placeholder:text-faint focus-visible:border-ring"
                    @keydown.esc.stop="text = ''"
                  />
                  <button
                    v-if="text"
                    type="button"
                    class="absolute right-0 top-0 grid size-8 place-items-center text-faint hover:text-foreground"
                    aria-label="Clear the search"
                    @click="text = ''"
                  >
                    <X class="size-3.5" />
                  </button>
                </div>
                <FilterChips v-if="folders.length" v-model="folder" :chips="chips" label="Folders" />
              </div>

              <div v-if="!shown.length" class="py-12 text-center">
                <SearchX class="mx-auto size-6 text-faint" aria-hidden="true" />
                <p class="mt-3 text-[13.5px] font-medium">Nothing in this project matches “{{ text }}”</p>
                <Button variant="ghost" size="sm" class="mt-2" @click="text = ''">Clear the search</Button>
              </div>

              <div
                v-for="(group, n) in groups"
                :key="n"
                class="grid items-start gap-6"
                :class="!(beside && wide) && group.length > 1 && 'lg:grid-cols-2'"
              >
                <section v-for="part in group" :key="part.kind" :aria-label="part.title" class="min-w-0">
                  <div class="mb-2 flex h-6 items-center gap-2">
                    <h3 class="text-[13px] font-semibold">{{ part.title }}</h3>
                    <span class="font-mono text-[11px] text-faint tabular-nums">{{ part.items.length }}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      class="ml-auto size-6 text-muted-foreground"
                      :aria-label="`New ${KINDS[part.kind].one} in ${project.name}`"
                      :title="`New ${KINDS[part.kind].one}`"
                      @click="create(part.kind)"
                      ><Plus
                    /></Button>
                  </div>
                  <ul class="border bg-card">
                    <ProjectRow
                      v-for="item in part.items"
                      :key="item.id"
                      :item="item"
                      :current="item.id === itemId"
                      :via="item.via ? names.get(item.via) : undefined"
                      @open="show(item.id === itemId ? null : item.id)"
                    />
                  </ul>
                </section>
              </div>
            </template>
          </div>
        </div>

        <div :class="wide && beside && 'w-[460px] shrink-0 border-l'">
          <InspectorFrame
            :mode="wide ? 'panel' : 'drawer'"
            :shown="beside"
            label="Item"
            :testid="ITEM_DRAWER"
            @close="close"
          >
            <ItemEditor
              v-if="creating"
              key="new"
              :id="null"
              :kind="creating"
              :place="{ project_id: project.id, folder: inFolder ?? '' }"
              @kind="create"
              @saved="show"
              @cancel="show(null)"
            />
            <ItemEditor
              v-else-if="current && editing"
              :id="current.id"
              :key="`edit-${current.id}`"
              :kind="current.kind"
              @saved="show"
              @cancel="show(current.id)"
            />
            <ItemDetail
              v-else-if="current"
              :item="current"
              closable
              @close="show(null)"
              @edit="edit(current.id)"
              @move="moveOpen = true"
              @trash="trashItems([current])"
            />
          </InspectorFrame>
        </div>
      </div>
      <MoveDialog v-model:open="moveOpen" :items="current ? [current] : []" />
      <RemoveProjectDialog v-model:open="removeOpen" :project="project" />
    </VaultGate>
  </div>
</template>
