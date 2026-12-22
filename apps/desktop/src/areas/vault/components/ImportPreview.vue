<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import {
  vaultImportApply,
  vaultImportArrange,
  vaultImportChoose,
  type ImportMode,
  type ImportOutcome,
  type ImportPlacement,
  type PlannedItem,
  type VaultImport,
} from "../api";
import { plural } from "../lists";
import { outcomeParts } from "../transfer";
import { useVault } from "../useVault";
import EditorField from "./EditorField.vue";
import KindTile from "./KindTile.vue";

/**
 * What an import would do, item by item, before it does it. Everything here is
 * worked out in Rust each time a choice changes.
 */
const props = defineProps<{ state: VaultImport }>();
const emit = defineEmits<{ next: [VaultImport]; done: [ImportOutcome] }>();

const toast = useToast();
const { projects, refresh } = useVault();

const busy = ref(false);
async function step(action: () => Promise<VaultImport>): Promise<void> {
  try {
    emit("next", await action());
  } catch (e) {
    toast.error("Couldn't change the import", (e as IpcError).message);
  }
}

const NEW = "new";
const KEEP = "keep";
const newName = ref(props.state.placement.project.to === "new" ? props.state.placement.project.name : "");
const target = ref(
  props.state.placement.project.to === "project" ? props.state.placement.project.id : props.state.placement.project.to,
);
const targets = computed(() => [
  { value: KEEP, label: props.state.has_projects ? "As in the file" : "No project" },
  ...projects.value.map((p) => ({ value: p.id, label: p.name })),
  { value: NEW, label: "New project…" },
]);
function arrange(part: Partial<ImportPlacement>, mode: ImportMode = props.state.mode): Promise<void> {
  return step(() => vaultImportArrange({ ...props.state.placement, ...part }, mode));
}
function place(to: string): void {
  target.value = to;
  if (to === NEW) {
    if (newName.value.trim()) void arrange({ project: { to: "new", name: newName.value.trim() } });
  } else void arrange({ project: to === KEEP ? { to: "keep" } : { to: "project", id: to } });
}
let nameTimer: ReturnType<typeof setTimeout> | undefined;
watch(newName, () => {
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => target.value === NEW && place(NEW), 300);
});

/** Only a file that holds a whole vault can take the place of one. */
const canReplace = computed(() => props.state.source === "cipi_backup" || props.state.source === "cipi_json");
const replacing = computed(() => props.state.mode === "replace");

type Shown = "all" | "add" | "update" | "nothing";
const shownKind = ref<Shown>("all");
const all = computed(() => props.state.plan.items);
const of = (kind: Shown): PlannedItem[] => (kind === "all" ? all.value : all.value.filter((i) => i.action === kind));
const filters = computed(() =>
  (
    [
      { value: "all", label: "Everything" },
      { value: "add", label: "New" },
      { value: "update", label: "Updates" },
      { value: "nothing", label: "Already here" },
    ] as { value: Shown; label: string }[]
  )
    .map((filter) => ({ ...filter, count: of(filter.value).length }))
    .filter((filter) => filter.count > 0),
);
const PAGE = 200;
const limit = ref(PAGE);
const listed = computed(() => of(shownKind.value));
const rows = computed(() => listed.value.slice(0, limit.value));
watch(shownKind, () => (limit.value = PAGE));

const taken = computed(() => all.value.filter((i) => i.taken).length);
const allTaken = computed(() => listed.value.length > 0 && listed.value.every((i) => i.taken));
const someTaken = computed(() => !allTaken.value && listed.value.some((i) => i.taken));
const choose = (items: readonly PlannedItem[], take: boolean): Promise<void> =>
  step(() =>
    vaultImportChoose(
      items.map((i) => i.id),
      take,
    ),
  );

function why(item: PlannedItem): { text: string; tone: string } {
  const twin = item.twin && item.twin !== item.name ? ` as ${item.twin}` : "";
  switch (item.because) {
    case "new":
      return { text: "New", tone: "text-success" };
    case "newer":
      return { text: "Newer than yours", tone: "text-info" };
    case "older":
      return { text: "Yours is newer", tone: "text-muted-foreground" };
    case "same":
      return { text: "Same as yours", tone: "text-muted-foreground" };
    case "duplicate":
      return { text: `Already here${twin}`, tone: "text-muted-foreground" };
    case "similar":
      return { text: twin ? `Like ${item.twin}` : "Differs from yours", tone: "text-warning" };
    case "trashed":
      return { text: "In your trash", tone: "text-warning" };
  }
}

const removedOpen = ref(false);
const leftOpen = ref(false);
const plan = computed(() => props.state.plan);
const extras = computed(() => {
  const { projects: made, queries, snippets, hosts } = plan.value.outcome;
  return outcomeParts({ added: 0, updated: 0, skipped: 0, removed: 0, projects: made, queries, snippets, hosts });
});
const nothingToDo = computed(() => taken.value === 0 && !extras.value.length && !plan.value.removed.length);
const action = computed(() =>
  replacing.value ? "Replace the vault" : taken.value ? `Import ${plural(taken.value, "item")}` : "Import",
);

async function apply(): Promise<void> {
  busy.value = true;
  try {
    const outcome = await vaultImportApply();
    await refresh();
    emit("done", outcome);
  } catch (e) {
    toast.error("Couldn't import", (e as IpcError).message);
  } finally {
    busy.value = false;
  }
}
const sure = ref(false);
watch(replacing, () => (sure.value = false));
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-testid="import-preview">
    <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-[1080px] space-y-5 px-6 py-6">
        <div class="flex flex-wrap items-end gap-x-4 gap-y-3">
          <EditorField label="Put the items in" for="import-project" class="w-56">
            <Select id="import-project" class="h-9 w-full" :model-value="target" :options="targets" @update:model-value="place" />
          </EditorField>
          <EditorField v-if="target === NEW" label="Name of the project" for="import-name" class="w-56">
            <Input id="import-name" v-model="newName" autofocus />
          </EditorField>
          <EditorField v-if="state.has_folders && target === KEEP" label="Its folders become">
            <SegmentedControl
              variant="plain"
              size="md"
              aria-label="Its folders become"
              :model-value="state.placement.groups"
              :options="[
                { value: 'folders', label: 'Folders' },
                { value: 'projects', label: 'Projects' },
              ]"
              @update:model-value="arrange({ groups: $event as ImportPlacement['groups'] })"
            />
          </EditorField>
          <EditorField v-if="canReplace" label="What is in the vault now" class="lg:ml-auto">
            <SegmentedControl
              variant="plain"
              size="md"
              aria-label="What is in the vault now"
              :model-value="state.mode"
              :options="[
                { value: 'merge', label: 'Stays' },
                { value: 'replace', label: 'Is replaced' },
              ]"
              @update:model-value="arrange({}, $event as ImportMode)"
            />
          </EditorField>
        </div>

        <InfoBanner v-if="replacing" variant="destructive">
          <p class="font-medium">
            The vault becomes what the backup says{{
              plan.removed.length ? `: ${plural(plan.removed.length, "item")} of yours not in it go to the trash` : ""
            }}
          </p>
          <p class="mt-0.5">Items you changed since go back to how the backup has them.</p>
          <button
            v-if="plan.removed.length"
            type="button"
            class="mt-1.5 flex items-center gap-1 font-medium underline underline-offset-2"
            :aria-expanded="removedOpen"
            @click="removedOpen = !removedOpen"
          >
            {{ removedOpen ? "Hide them" : "Show them" }}
          </button>
          <p v-if="removedOpen" class="mt-1.5">{{ plan.removed.map((i) => i.name).join(", ") }}</p>
        </InfoBanner>

        <section aria-label="Items">
          <div class="mb-2.5 flex flex-wrap items-center gap-3">
            <SegmentedControl
              v-if="filters.length > 2"
              variant="plain"
              size="md"
              aria-label="Show"
              :model-value="shownKind"
              :options="filters"
              @update:model-value="shownKind = $event as Shown"
            />
            <p class="ml-auto text-[13px] text-muted-foreground">{{ taken }} of {{ plural(all.length, "item") }} chosen</p>
          </div>
          <div v-if="all.length" class="border bg-card">
            <label class="flex h-9 cursor-pointer items-center gap-3 border-b bg-muted px-3.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                class="size-4 accent-brand"
                :checked="allTaken"
                :indeterminate="someTaken"
                @change="choose(listed, !allTaken)"
              />
              {{ allTaken ? "Choose none" : "Choose all of these" }}
            </label>
            <ul>
              <li v-for="item in rows" :key="item.id" class="border-b last:border-b-0">
                <label
                  class="flex min-h-[46px] cursor-pointer items-center gap-3 px-3.5 py-1.5 hover:bg-accent/50"
                  :class="!item.taken && 'text-muted-foreground'"
                >
                  <input
                    type="checkbox"
                    class="size-4 shrink-0 accent-brand"
                    :checked="item.taken"
                    :aria-label="item.name"
                    @change="choose([item], !item.taken)"
                  />
                  <KindTile :kind="item.kind" size="sm" />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-[13.5px] font-medium">{{ item.name }}</span>
                    <span class="block truncate text-xs text-muted-foreground">{{ item.detail }}</span>
                  </span>
                  <span class="hidden w-[26%] min-w-0 truncate text-xs text-muted-foreground sm:block">
                    {{ [item.project, item.folder].filter(Boolean).join(" / ") || "No project" }}
                  </span>
                  <span class="w-[190px] shrink-0 truncate text-right text-xs font-medium" :class="why(item).tone" :title="why(item).text">
                    {{ why(item).text }}
                  </span>
                </label>
              </li>
            </ul>
            <button
              v-if="rows.length < listed.length"
              type="button"
              class="h-10 w-full border-t text-[13px] font-medium text-brand hover:bg-accent/50"
              @click="limit = listed.length"
            >
              Show {{ listed.length - rows.length }} more
            </button>
          </div>
          <p v-else class="border border-dashed px-4 py-8 text-center text-[13.5px] text-muted-foreground">
            There is nothing to import in this file.
          </p>
        </section>

        <p v-if="extras.length" class="text-[13px] text-muted-foreground">It also brings {{ extras.join(", ") }}.</p>

        <section v-if="state.left_out.length">
          <button
            type="button"
            class="flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
            :aria-expanded="leftOpen"
            @click="leftOpen = !leftOpen"
          >
            <ChevronRight class="size-4 transition-transform" :class="leftOpen && 'rotate-90'" aria-hidden="true" />
            {{ plural(state.left_out.length, "entry", "entries") }} left out
          </button>
          <ul v-if="leftOpen" class="mt-2 border bg-card text-[13px]">
            <li v-for="(entry, n) in state.left_out" :key="n" class="flex gap-3 border-b px-3.5 py-2 last:border-b-0">
              <span class="w-40 shrink-0 truncate font-medium">{{ entry.name }}</span>
              <span class="text-muted-foreground">{{ entry.reason }}</span>
            </li>
          </ul>
        </section>
      </div>
    </div>
    <div class="flex h-16 shrink-0 items-center gap-3 border-t px-6">
      <label v-if="replacing" class="flex cursor-pointer items-center gap-2 text-[13px]">
        <input v-model="sure" type="checkbox" class="size-4 accent-brand" /> Replace what is in the vault now
      </label>
      <p v-else class="min-w-0 truncate text-[13px] text-muted-foreground">
        {{ nothingToDo ? "Everything in this file is already in the vault." : "Nothing changes until you import." }}
      </p>
      <Button
        class="ml-auto"
        :variant="replacing ? 'destructive' : 'default'"
        :disabled="busy || nothingToDo || (replacing && !sure) || (target === NEW && !newName.trim())"
        data-testid="apply-import"
        @click="apply"
      >
        <Spinner v-if="busy" class="!size-3.5" /> {{ action }}
      </Button>
    </div>
  </div>
</template>
