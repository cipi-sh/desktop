<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { Copy, EllipsisVertical, ExternalLink, GitBranchPlus, GitCommitHorizontal, Redo2, RotateCcw, Undo2 } from "lucide-vue-next";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { openInBrowser } from "@/ipc/client";
import { humaniseAgo } from "@/lib/utils";

import { gitCommit, type CommitDetail } from "../api";
import { copyText } from "../lib/open";
import { problemOf } from "../lib/problem";
import { short } from "../lib/words";
import type { Repo } from "../useRepo";
import BranchDialog from "./BranchDialog.vue";
import CommitRefs from "./CommitRefs.vue";
import FilesChanged from "./FilesChanged.vue";

/** One commit: who, why, what, and what can be done with it. */
const props = defineProps<{ repo: Repo; hash: string }>();
const emit = defineEmits<{ go: [string] }>();

const detail = shallowRef<CommitDetail | null>(null);
const error = ref<string | null>(null);
const naming = ref(false);
const reverting = ref(false);

let latest = 0;
async function load(): Promise<void> {
  const mine = ++latest;
  error.value = null;
  try {
    const found = await gitCommit(props.repo.id, props.hash);
    if (mine === latest) detail.value = found;
  } catch (e) {
    if (mine === latest) error.value = problemOf(e).message;
  }
}
watch(
  () => props.hash,
  () => void load(),
  { immediate: true },
);
// The refs and what is pushed change; the commit itself does not.
watch(props.repo.snapshot, () => void load());

const commit = computed(() => detail.value?.commit);
const busy = computed(() => props.repo.busy.value !== null);
const isLast = computed(() => props.repo.snapshot.value?.status.head === commit.value?.hash);
const exact = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "short" });
</script>

<template>
  <section class="min-h-0 min-w-0 flex-1 overflow-y-auto bg-card" aria-label="Commit">
    <AsyncState :loading="!commit && !error" :error="error" @retry="load">
      <template v-if="commit && detail">
        <header class="px-6 pb-4 pt-5">
          <div class="flex items-start gap-3">
            <h3 class="selectable min-w-0 flex-1 font-display text-[18px] font-bold leading-snug tracking-tight [overflow-wrap:anywhere]">
              {{ commit.subject }}
            </h3>
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button variant="outline" size="sm" class="w-8 px-0" aria-label="What to do with this commit" title="More" data-testid="commit-menu">
                  <EllipsisVertical />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="w-64">
                <DropdownMenuItem @select="copyText(commit.hash, 'Commit')"><Copy class="size-4" /> Copy the full hash</DropdownMenuItem>
                <DropdownMenuItem v-if="repo.hosting.value && detail.pushed" @select="openInBrowser(repo.hosting.value.commit(commit.hash))">
                  <ExternalLink class="size-4" /> Open on {{ repo.hosting.value.name }}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem :disabled="busy" @select="naming = true">
                  <GitBranchPlus class="size-4" /> Create a branch here
                </DropdownMenuItem>
                <DropdownMenuItem v-if="!isLast" :disabled="busy" @select="repo.act({ do: 'cherry_pick', commit: commit.hash })">
                  <Redo2 class="size-4" /> Copy to {{ repo.snapshot.value?.status.branch ?? "here" }}
                </DropdownMenuItem>
                <DropdownMenuItem v-if="isLast && !detail.pushed" :disabled="busy" @select="repo.act({ do: 'undo' })">
                  <RotateCcw class="size-4" /> Undo, and keep its changes
                </DropdownMenuItem>
                <DropdownMenuItem :disabled="busy" @select="reverting = true">
                  <Undo2 class="size-4" /> Revert with a new commit
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <p v-if="commit.body" class="selectable mt-2.5 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{{ commit.body }}</p>
          <div class="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-muted-foreground">
            <span class="font-medium text-foreground" :title="commit.email">{{ commit.author }}</span>
            <span :title="exact.format(commit.date * 1000)">{{ humaniseAgo(commit.date) }}</span>
            <button
              type="button"
              class="inline-flex items-center gap-1 font-mono text-[12px] hover:text-foreground"
              :title="`Copy ${commit.hash}`"
              @click="copyText(commit.hash, 'Commit')"
            >
              <GitCommitHorizontal class="size-3.5" /> {{ short(commit.hash) }}
            </button>
            <span v-if="!detail.pushed" class="inline-flex items-center gap-1.5">
              <span class="size-2 bg-warning" aria-hidden="true" /> Not pushed yet
            </span>
            <CommitRefs :refs="commit.refs" />
          </div>
          <p v-if="commit.parents.length > 1" class="mt-2 text-[12.5px] text-muted-foreground">
            Merges
            <template v-for="(parent, i) in commit.parents" :key="parent">
              {{ i ? "and" : "" }}
              <button type="button" class="font-mono text-[12px] text-brand hover:underline" @click="emit('go', parent)">{{ short(parent) }}</button>
            </template>
          </p>
          <p v-if="commit.committer" class="mt-2 text-[12.5px] text-muted-foreground">Committed by {{ commit.committer }}</p>
        </header>
        <FilesChanged v-if="detail.files.length" :repo="repo.id" :target="{ of: 'commit', hash: commit.hash }" :files="detail.files" class="border-t" />
        <p v-else class="border-t px-6 py-6 text-[13px] text-muted-foreground">
          {{ commit.parents.length > 1 ? "This merge changed nothing by itself." : "This commit changes no files." }}
        </p>
      </template>
    </AsyncState>

    <BranchDialog v-model:open="naming" :repo="repo" :from="{ value: hash, label: `commit ${short(hash)}` }" />
    <ConfirmDialog
      v-model:open="reverting"
      :title="`Revert ${short(hash)}?`"
      confirm-label="Revert"
      tone="primary"
      :icon="Undo2"
      @confirm="repo.act({ do: 'revert', commit: hash })"
    >
      A new commit on {{ repo.snapshot.value?.status.branch ?? "this branch" }} takes back what “{{ commit?.subject }}” changed. The
      history stays as it is.
    </ConfirmDialog>
  </section>
</template>
