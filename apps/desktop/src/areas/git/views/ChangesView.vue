<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { Archive, ArrowDown, ArrowUp, CheckCheck, List, ListTree, Search, Undo2 } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import { humaniseAgo } from "@/lib/utils";

import type { FileDiff, Part, Repository } from "../api";
import CommitBox from "../components/CommitBox.vue";
import ConflictPane from "../components/ConflictPane.vue";
import FileRows from "../components/FileRows.vue";
import WorkDiff from "../components/WorkDiff.vue";
import { keepSelection, rangeOf, sectionsOf, type Entry, type SectionId } from "../lib/changes";
import { diffPreferences } from "../lib/diffPreferences";
import { openEditor } from "../lib/open";
import { onAsk } from "../lib/requests";
import { useAsking } from "../lib/useAsking";
import { many, splitPath } from "../lib/words";
import type { Repo } from "../useRepo";

/** What changed since the last commit: choose what goes in the next one. */
const props = defineProps<{ repo: Repo; repository: Repository }>();
const router = useRouter();

const TREE_KEY = "cipi.git.tree";
const tree = ref(localStorage.getItem(TREE_KEY) === "1");
watch(tree, (on) => localStorage.setItem(TREE_KEY, on ? "1" : "0"));

const snapshot = computed(() => props.repo.snapshot.value);
const files = computed(() => snapshot.value?.status.files ?? []);
const filter = ref("");
const all = computed(() => sectionsOf(files.value));
const sections = computed(() => sectionsOf(files.value, filter.value));
const flat = computed(() => [...sections.value.conflicts, ...sections.value.staged, ...sections.value.unstaged]);
const busy = computed(() => props.repo.busy.value !== null);

const LISTS: { id: SectionId; title: string }[] = [
  { id: "conflicts", title: "In conflict" },
  { id: "staged", title: "Staged" },
  { id: "unstaged", title: "Changes" },
];
const folded = reactive<Record<SectionId, Set<string>>>({
  conflicts: new Set(),
  staged: new Set(),
  unstaged: new Set(),
});
function fold(section: SectionId, path: string): void {
  if (!folded[section].delete(path)) folded[section].add(path);
}

const selected = ref<string[]>([]);
const active = computed(() => flat.value.find((e) => e.key === selected.value[selected.value.length - 1]) ?? null);

watch(
  flat,
  (now, before) => {
    selected.value = keepSelection(selected.value, before ?? [], now);
  },
  { immediate: true },
);

function select(entry: Entry, event?: MouseEvent): void {
  if (event?.shiftKey) {
    const from = selected.value[0];
    selected.value = rangeOf(flat.value.map((e) => e.key), from, entry.key);
    if (selected.value[0] === entry.key) selected.value.reverse();
  } else if (event?.metaKey || event?.ctrlKey) {
    const rest = selected.value.filter((key) => key !== entry.key);
    selected.value = rest.length < selected.value.length && rest.length ? rest : [...rest, entry.key];
  } else selected.value = [entry.key];
}

function move(entries: Entry[]): void {
  if (!entries.length || entries[0].section === "conflicts") return;
  const doing = entries[0].section === "staged" ? "unstage" : "stage";
  void props.repo.act({ do: doing, paths: entries.map((e) => e.path) }, true);
}

/** The selected files of the list the last one is in. */
function chosen(): Entry[] {
  return flat.value.filter((e) => e.section === active.value?.section && selected.value.includes(e.key));
}

const list = ref<HTMLElement | null>(null);
const diffPane = ref<{ focus: () => void } | null>(null);

function onKey(event: KeyboardEvent): void {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const at = flat.value.findIndex((e) => e.key === active.value?.key);
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const next = flat.value[Math.min(flat.value.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)))];
    if (next) {
      selected.value = event.shiftKey ? [...selected.value.filter((k) => k !== next.key), next.key] : [next.key];
      void nextTick(() => list.value?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" }));
    }
  } else if (event.key === " ") move(chosen());
  else if (event.key === "Enter") diffPane.value?.focus();
  else if ((event.key === "Backspace" || event.key === "Delete") && active.value?.section === "unstaged") ask(chosen());
  else return;
  event.preventDefault();
}

/** What is about to be lost. */
const { about: losing, open: asking, ask: askLoss } = useAsking<{ entries: Entry[] } | { diff: FileDiff; parts: Part[] }>();
function ask(entries: Entry[]): void {
  if (entries.length) askLoss({ entries });
}
const loss = computed(() => {
  const what = losing.value;
  if (!what) return { title: "", text: "", label: "" };
  if ("diff" in what) {
    const lines = what.parts.reduce((n, p) => n + (p.lines?.length ?? 0), 0);
    const name = splitPath(what.diff.path).name;
    return {
      title: lines ? `Discard ${many(lines, "changed line")} of ${name}?` : `Discard this part of ${name}?`,
      text: "The file goes back to how it was there. This cannot be undone.",
      label: "Discard",
    };
  }
  const created = what.entries.filter((e) => e.change === "untracked").length;
  const [first] = what.entries;
  const one = what.entries.length === 1;
  if (one && created) {
    return {
      title: `Delete ${splitPath(first.path).name}?`,
      text: "Git does not know this file yet, so it cannot be brought back.",
      label: "Delete the file",
    };
  }
  return {
    title: one ? `Discard the changes of ${splitPath(first.path).name}?` : `Discard ${many(what.entries.length, "file")}?`,
    text: `${one ? "The file goes" : "They go"} back to ${all.value.staged.length ? "what is staged, or to " : ""}the last commit${
      created ? `, and ${created === 1 ? "one new file is" : `${created} new files are`} deleted` : ""
    }. This cannot be undone.`,
    label: "Discard",
  };
});
function lose(): void {
  const what = losing.value;
  if (!what) return;
  if ("entries" in what) void props.repo.act({ do: "discard", paths: what.entries.map((e) => e.path) });
  else {
    const { diff, parts } = what;
    const paths = diff.from ? [diff.path, diff.from] : [diff.path];
    const { context } = diffPreferences;
    void props.repo.act({ do: "pick", paths, pick: "discard", digest: diff.digest, context, parts }, true);
  }
}

const status = computed(() => snapshot.value?.status);
const commitBox = ref<InstanceType<typeof CommitBox> | null>(null);
const search = ref<HTMLInputElement | null>(null);
const stopAsking = onAsk("commit", () => void nextTick(() => commitBox.value?.focus()));
onBeforeUnmount(stopAsking);
defineExpose({ find: () => search.value?.focus() });
onMounted(() => list.value?.focus({ preventScroll: true }));

const settled = computed(() => all.value.conflicts.length === 0);
</script>

<template>
  <div v-if="snapshot && !files.length && !snapshot.operation" class="flex min-h-0 flex-1 flex-col">
    <EmptyState
      page
      :icon="CheckCheck"
      :title="status?.head ? 'Nothing to commit' : 'No commits yet'"
      :description="
        status?.head
          ? 'Every change is committed. Edit a file and it appears here.'
          : 'Add a file to this folder and it appears here, ready for the first commit.'
      "
    >
      <div class="flex flex-col items-center gap-5">
        <div class="flex flex-wrap justify-center gap-2">
          <Button v-if="status?.ahead" variant="outline" size="sm" :disabled="busy" @click="repo.act({ do: 'push' })">
            <ArrowUp /> Push {{ many(status.ahead, "commit") }}
          </Button>
          <Button v-if="status?.behind" variant="outline" size="sm" :disabled="busy" @click="repo.act({ do: 'pull' })">
            <ArrowDown /> Pull {{ many(status.behind, "commit") }}
          </Button>
          <Button variant="outline" size="sm" @click="openEditor(repository)">Open in editor</Button>
          <Button
            v-if="status?.stashes"
            variant="outline"
            size="sm"
            @click="router.push(`/git/${repo.id}/stashes`)"
          >
            <Archive /> See {{ many(status.stashes, "stash", "stashes") }}
          </Button>
        </div>
        <div v-if="snapshot.last" class="max-w-md border bg-card px-4 py-3 text-left">
          <p class="eyebrow">Last commit</p>
          <div class="mt-1 flex items-baseline gap-3">
            <p class="min-w-0 flex-1 truncate text-[13px] font-medium" :title="snapshot.last.subject">
              {{ snapshot.last.subject }}
            </p>
            <Button
              v-if="!snapshot.pushed"
              variant="ghost"
              size="sm"
              class="h-6 px-2 text-[11.5px]"
              :disabled="busy"
              title="Its changes come back here, staged"
              @click="repo.act({ do: 'undo' })"
            >
              <Undo2 class="!size-3" /> Undo
            </Button>
          </div>
          <p class="mt-0.5 text-xs text-muted-foreground">{{ snapshot.last.author }}, {{ humaniseAgo(snapshot.last.date) }}</p>
        </div>
      </div>
    </EmptyState>
  </div>

  <div v-else class="flex min-h-0 flex-1">
    <div class="flex w-[264px] shrink-0 flex-col border-r bg-card lg:w-[300px] xl:w-[340px]">
      <div class="flex h-12 shrink-0 items-center gap-1.5 border-b pl-3 pr-2">
        <label class="relative min-w-0 flex-1">
          <Search class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <input
            ref="search"
            v-model="filter"
            type="search"
            class="h-7 w-full border bg-background pl-7 pr-2 text-[12.5px] placeholder:text-faint"
            :placeholder="`Filter ${many(files.length, 'file')}`"
            aria-label="Filter files"
            @keydown.esc="filter = ''"
          />
        </label>
        <Button
          variant="ghost"
          size="sm"
          class="h-7 w-7 px-0 text-muted-foreground"
          :aria-label="tree ? 'Show as a list' : 'Show as folders'"
          :title="tree ? 'Show as a list' : 'Show as folders'"
          @click="tree = !tree"
        >
          <component :is="tree ? List : ListTree" />
        </Button>
      </div>

      <div
        ref="list"
        class="group/list scrollbar-slim min-h-0 flex-1 overflow-y-auto pb-3 focus-visible:outline-none"
        tabindex="0"
        role="listbox"
        aria-multiselectable="true"
        aria-label="Changed files. Space stages or unstages, Enter goes to the changes."
        data-testid="file-list"
        @keydown.self="onKey"
      >
        <template v-for="{ id, title } in LISTS" :key="id">
          <template v-if="sections[id].length || (id !== 'conflicts' && !filter)">
            <div class="flex h-9 items-end gap-1 pb-1 pl-3.5 pr-1.5">
              <h3 class="eyebrow min-w-0 flex-1 truncate leading-6">
                {{ title }} <span class="ml-1 font-mono tabular-nums text-faint">{{ sections[id].length }}</span>
              </h3>
              <Button
                v-if="id === 'unstaged' && sections.unstaged.length"
                variant="ghost"
                size="sm"
                class="h-6 w-6 px-0 text-muted-foreground [&_svg]:size-3.5"
                aria-label="Discard all changes"
                title="Discard all changes"
                :disabled="busy"
                @click="ask(sections.unstaged)"
              >
                <Undo2 />
              </Button>
              <Button
                v-if="id !== 'conflicts' && sections[id].length"
                variant="ghost"
                size="sm"
                class="h-6 px-2 text-[11.5px] text-muted-foreground"
                :disabled="busy"
                :data-testid="`${id}-all`"
                @click="
                  filter ? move(sections[id]) : repo.act({ do: id === 'staged' ? 'unstage_all' : 'stage_all' }, true)
                "
              >
                {{ id === "staged" ? "Unstage all" : "Stage all" }}
              </Button>
            </div>
            <FileRows
              v-if="sections[id].length"
              :entries="sections[id]"
              :selected="selected"
              :active="active?.key ?? null"
              :tree="tree"
              :folded="folded[id]"
              :disabled="busy"
              @select="select"
              @move="move"
              @discard="ask"
              @open="(e) => e.change !== 'deleted' && openEditor(repository, e.path)"
              @fold="fold(id, $event)"
            />
            <p v-else class="px-3.5 pb-1 text-[12px] leading-relaxed text-faint">
              {{ id === "staged" ? "Nothing yet. Stage what belongs in the next commit." : "Everything is staged." }}
            </p>
          </template>
        </template>
        <p v-if="filter && !flat.length" class="px-3.5 py-6 text-center text-[12.5px] text-muted-foreground">
          No changed file matches “{{ filter }}”.
          <button type="button" class="font-medium text-brand hover:underline" @click="filter = ''">Clear</button>
        </p>
        <InfoBanner v-if="status?.more" variant="warning" class="mx-3 mt-3">
          There are more files than can be shown. A folder of dependencies may be missing from .gitignore.
        </InfoBanner>
      </div>

      <CommitBox
        v-if="settled && (!snapshot?.operation || snapshot.operation.kind === 'merge')"
        ref="commitBox"
        :repo="repo"
        :staged="all.staged.length"
        :unstaged="all.unstaged.length"
      />
    </div>

    <ConflictPane
      v-if="active?.section === 'conflicts'"
      :key="`conflict ${active.path}`"
      :repo="repo"
      :repository="repository"
      :entry="active"
    />
    <WorkDiff
      v-else-if="active"
      ref="diffPane"
      :repo="repo"
      :repository="repository"
      :entry="active"
      @move="move([active])"
      @discard="ask([active])"
      @discard-part="(diff, parts) => askLoss({ diff, parts })"
      @history="router.push({ path: `/git/${repo.id}/history`, query: { path: active.path } })"
      @ignore="repo.act({ do: 'ignore', path: active.path })"
      @stash="repo.act({ do: 'stash', message: splitPath(active.path).name, paths: [active.path] })"
    />
    <div v-else class="flex flex-1 items-center justify-center text-[13px] text-muted-foreground">
      {{ flat.length ? "Choose a file to see what changed." : "Nothing to show." }}
    </div>
  </div>

  <ConfirmDialog
    v-model:open="asking"
    :title="loss.title"
    :confirm-label="loss.label"
    tone="danger"
    :icon="Undo2"
    @confirm="lose"
  >
    {{ loss.text }}
    <ul v-if="losing && 'entries' in losing && losing.entries.length > 1" class="mt-2 max-h-32 overflow-y-auto font-mono text-xs">
      <li v-for="entry in losing.entries.slice(0, 50)" :key="entry.key" class="truncate">{{ entry.path }}</li>
      <li v-if="losing.entries.length > 50">and {{ losing.entries.length - 50 }} more</li>
    </ul>
  </ConfirmDialog>
</template>
