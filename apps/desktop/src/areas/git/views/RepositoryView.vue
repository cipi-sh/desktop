<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, type Component } from "vue";
import { useRoute, useRouter } from "vue-router";
import { FolderX, GitBranch, ShieldQuestion, TriangleAlert, X } from "lucide-vue-next";

import PageHeader from "@/components/PageHeader.vue";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";

import { gitForget, gitTrust } from "../api";
import BranchSwitcher from "../components/BranchSwitcher.vue";
import FailureDialogs from "../components/FailureDialogs.vue";
import OpenMenu from "../components/OpenMenu.vue";
import OperationBanner from "../components/OperationBanner.vue";
import RemoteDialog from "../components/RemoteDialog.vue";
import SyncButtons from "../components/SyncButtons.vue";
import { copyText } from "../lib/open";
import { problemOf } from "../lib/problem";
import { useWatching } from "../lib/useWatching";
import { percentIn, tidyPath } from "../lib/words";
import { useRepositories } from "../store";
import { useRepo } from "../useRepo";
import BranchesView from "./BranchesView.vue";
import ChangesView from "./ChangesView.vue";
import HistoryView from "./HistoryView.vue";
import ServersView from "./ServersView.vue";
import StashesView from "./StashesView.vue";

/** A repository: its toolbar, its tabs, and the one that is open. The page is
 *  made anew for each repository (`:key` on the route). */
const props = defineProps<{ id: string; tab: string }>();
const route = useRoute();
const router = useRouter();
const toast = useToast();

const { find, load, repositories, problem: listProblem, remember, include, current } = useRepositories();
const repo = useRepo(props.id);
const repository = computed(() => find(props.id));
const status = computed(() => repo.snapshot.value?.status ?? null);

const TABS: { id: string; label: string; view: Component }[] = [
  { id: "changes", label: "Changes", view: ChangesView },
  { id: "history", label: "History", view: HistoryView },
  { id: "branches", label: "Branches", view: BranchesView },
  { id: "stashes", label: "Stashes", view: StashesView },
  { id: "servers", label: "Servers", view: ServersView },
];
const open = computed(() => TABS.find((t) => t.id === props.tab) ?? TABS[0]);
const counts = computed<Record<string, string>>(() => ({
  changes: status.value?.files.length ? `${status.value.files.length}${status.value.more ? "+" : ""}` : "",
  stashes: status.value?.stashes ? String(status.value.stashes) : "",
}));
const pathOf = (tab: string): string => (tab === "changes" ? `/git/${props.id}` : `/git/${props.id}/${tab}`);

remember(props.id);
onMounted(() => {
  if (!repositories.value) void load();
  void repo.look();
});
useWatching(() => (repo.busy.value ? Promise.resolve() : repo.look()), 4000);

const view = ref<{ find?: () => void; create?: () => void } | null>(null);
let unregister: (() => void) | null = null;
onMounted(() => {
  unregister = registerViewActions({
    find: () => view.value?.find?.(),
    refresh: () => void repo.look(),
  });
});
onBeforeUnmount(() => unregister?.());

const remoteOpen = ref(false);
const upstream = computed(() => {
  const s = status.value;
  if (!s) return "";
  if (!s.branch) return "A commit is checked out, not a branch. Create a branch to keep new commits.";
  if (!s.head) return "No commits yet";
  if (s.upstream_gone) return `${s.upstream} is gone from the remote`;
  if (!s.upstream) return repo.snapshot.value?.remotes.length ? "This branch is only on this computer" : "Only on this computer";
  if (s.ahead && s.behind) return `${s.ahead} to push and ${s.behind} to pull with ${s.upstream}`;
  if (s.ahead) return `${s.ahead} to push to ${s.upstream}`;
  if (s.behind) return `${s.behind} to pull from ${s.upstream}`;
  return `Same as ${s.upstream}`;
});

const DOING: Record<string, string> = {
  fetch: "Fetching",
  pull: "Pulling",
  push: "Pushing",
  commit: "Committing, and running the hooks of the repository",
  merge: "Merging",
  promote: "Promoting",
  continue: "Going on",
};
/** Quick work gets no words: they would only flicker. */
const slow = ref(false);
let wait: ReturnType<typeof setTimeout> | undefined;
watch(repo.busy, (doing) => {
  clearTimeout(wait);
  slow.value = false;
  if (doing && DOING[doing]) wait = setTimeout(() => (slow.value = true), 350);
});
onBeforeUnmount(() => clearTimeout(wait));
const percent = computed(() => percentIn(repo.progress.value));

async function forget(): Promise<void> {
  const known = repository.value;
  try {
    await gitForget(props.id);
    if (current.value === props.id) current.value = null;
    await load();
    toast.success(`${known?.name ?? "The repository"} is off the list`, "Its folder is untouched.");
    await router.replace("/git");
  } catch (e) {
    toast.error(problemOf(e).message);
  }
}

async function trust(): Promise<void> {
  try {
    await gitTrust(props.id);
    await repo.look();
    if (repository.value) include(repository.value);
  } catch (e) {
    toast.error(problemOf(e).message);
  }
}

const trouble = computed(() => (repo.snapshot.value ? null : repo.problem.value));
</script>

<template>
  <div class="flex h-full min-w-0 flex-col">
    <PageHeader :title="repository?.name ?? 'Git'">
      <template v-if="repository && repo.snapshot.value" #actions>
        <BranchSwitcher :repo="repo" />
        <OpenMenu :repo="repo" :repository="repository" @remote="remoteOpen = true" @forget="forget" />
      </template>
    </PageHeader>

    <EmptyState
      v-if="repositories && !repository"
      page
      :icon="GitBranch"
      title="This repository is not on the list"
      description="Its site may be gone, or its folder was removed from the list."
    >
      <Button variant="outline" size="sm" @click="router.replace('/git')">See all repositories</Button>
    </EmptyState>
    <EmptyState
      v-else-if="repository?.missing"
      page
      :icon="FolderX"
      title="The folder is gone"
      :description="`There is no repository at ${tidyPath(repository.root)} any more. If you moved it, add it again from its new place.`"
    >
      <Button v-if="repository.added" variant="outline" size="sm" @click="forget"><X /> Remove from this list</Button>
    </EmptyState>
    <EmptyState
      v-else-if="trouble?.code === 'untrusted'"
      page
      :icon="ShieldQuestion"
      title="This folder belongs to another user"
      description="Git does not open it until you say you trust it: a repository can bring programs that run when you use it."
    >
      <Button size="sm" @click="trust">Trust this folder</Button>
    </EmptyState>
    <AsyncState
      v-else
      :loading="!repository || !status ? !trouble && !listProblem : false"
      :error="trouble?.message ?? (repository ? null : listProblem?.message)"
      pad="flex-1"
      @retry="repository ? repo.look() : load()"
    >
      <template v-if="repository && status">
        <div class="flex h-12 shrink-0 items-stretch gap-1 border-b bg-background pl-3 pr-4">
          <nav class="flex min-w-0 flex-1 overflow-x-auto" aria-label="Repository">
            <RouterLink
              v-for="tab in TABS"
              :key="tab.id"
              :to="pathOf(tab.id)"
              class="flex shrink-0 items-center gap-1.5 border-b-2 px-3 text-[13px] focus-visible:outline-offset-[-3px]"
              :class="tab.id === open.id ? 'border-live font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'"
              :aria-current="tab.id === open.id ? 'page' : undefined"
            >
              {{ tab.label }}
              <span v-if="counts[tab.id]" class="font-mono text-[11px] font-normal tabular-nums text-muted-foreground">{{ counts[tab.id] }}</span>
            </RouterLink>
          </nav>
          <SyncButtons :repo="repo" class="self-center" @add-remote="remoteOpen = true" />
        </div>
        <OperationBanner :repo="repo" />

        <component :is="open.view" ref="view" :key="open.id + String(route.query.from ?? '')" :repo="repo" :repository="repository" />

        <footer class="relative flex h-8 shrink-0 items-center gap-3 border-t bg-sidebar px-4 text-[11.5px] text-muted-foreground" data-testid="status-line">
          <template v-if="slow && repo.busy.value">
            <span
              v-if="percent !== null"
              class="absolute -top-px left-0 h-0.5 bg-live transition-[width]"
              :style="{ width: `${percent}%` }"
              aria-hidden="true"
            />
            <Spinner class="size-3.5 shrink-0" />
            <span class="min-w-0 flex-1 truncate" role="status">
              {{ DOING[repo.busy.value] }}<span v-if="repo.progress.value" class="ml-2 font-mono text-[11px] text-faint">{{ repo.progress.value }}</span>
            </span>
            <button type="button" class="shrink-0 font-medium text-foreground hover:underline" @click="repo.cancel()">Stop</button>
          </template>
          <template v-else>
            <button
              type="button"
              class="min-w-0 truncate font-mono text-[11px] hover:text-foreground"
              title="Copy the path"
              @click="copyText(repository.root, 'Path')"
            >
              {{ tidyPath(repository.root) }}
            </button>
            <span class="flex-1" />
            <span v-if="repo.problem.value" class="flex min-w-0 items-center gap-1.5 text-warning" :title="repo.problem.value.message">
              <TriangleAlert class="size-3.5 shrink-0" /> <span class="truncate">{{ repo.problem.value.message }}</span>
            </span>
            <span v-else class="min-w-0 truncate">{{ upstream }}</span>
          </template>
        </footer>
        <FailureDialogs :repo="repo" :repository="repository" />
        <RemoteDialog v-model:open="remoteOpen" :repo="repo" />
      </template>
    </AsyncState>
  </div>
</template>
