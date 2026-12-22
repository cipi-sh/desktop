<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import {
  ArrowRight,
  Brush,
  Cloud,
  EllipsisVertical,
  ExternalLink,
  GitBranch,
  GitMerge,
  History,
  Pencil,
  Plus,
  Rocket,
  Search,
  Trash2,
} from "lucide-vue-next";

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
import EmptyState from "@/components/ui/EmptyState.vue";
import { useToast } from "@/composables/useToast";
import { openInBrowser } from "@/ipc/client";
import { humaniseAgo } from "@/lib/utils";

import type { Branch } from "../api";
import BranchDialog from "../components/BranchDialog.vue";
import PromoteDialog from "../components/PromoteDialog.vue";
import { useAsking } from "../lib/useAsking";
import { useBranches, withoutRemote } from "../lib/useBranches";
import { finishedBranches, many } from "../lib/words";
import type { Repo } from "../useRepo";

/** Every branch, here and on the remote, and the ones that can go. */
const props = defineProps<{ repo: Repo }>();
const router = useRouter();

const { local, remote, loading, error, load } = useBranches(props.repo);
const words = ref("");
const matches = (b: Branch): boolean => b.name.toLowerCase().includes(words.value.trim().toLowerCase());
const groups = computed(() =>
  [
    { title: "On this computer", branches: local.value.filter(matches) },
    { title: "Only on the remote", branches: remote.value.filter(matches) },
  ].filter((g) => g.branches.length),
);

const snapshot = computed(() => props.repo.snapshot.value);
const current = computed(() => snapshot.value?.status.branch ?? null);
const base = computed(() => snapshot.value?.default_branch ?? null);
const hosting = computed(() => props.repo.hosting.value);
const busy = computed(() => props.repo.busy.value !== null);
const finished = computed(() => finishedBranches(local.value, [base.value, current.value]));

const creating = ref(false);
const start = shallowRef<{ value: string; label: string } | null>(null);
const renaming = ref<string | null>(null);
const promoting = ref<string | null>(null);
const { about: deleting, open: askingDelete, ask } = useAsking<Branch>();
const alsoRemote = ref(false);
const cleaning = ref(false);
const search = ref<HTMLInputElement | null>(null);
defineExpose({ find: () => search.value?.focus(), create: () => create() });

function create(from?: Branch): void {
  start.value = from ? { value: from.name, label: from.name } : null;
  creating.value = true;
}

function askDelete(branch: Branch): void {
  alsoRemote.value = false;
  ask(branch);
}

function remove(): void {
  const branch = deleting.value;
  if (!branch) return;
  if (branch.remote) void props.repo.act({ do: "delete_remote_branch", name: branch.name });
  else void props.repo.act({ do: "delete_branch", name: branch.name, remote: alsoRemote.value });
}

async function clean(): Promise<void> {
  const names = finished.value.map((b) => b.name);
  let gone = 0;
  for (const name of names) {
    if (!(await props.repo.act({ do: "delete_branch", name }, true))) break;
    gone += 1;
  }
  if (gone) useToast().success(`Deleted ${many(gone, "finished branch", "finished branches")}`);
}

const isKept = (b: Branch): boolean => [base.value, "main", "master", "production", "prod"].includes(withoutRemote(b));
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-[1100px] px-6 py-5">
      <div class="flex flex-wrap items-center gap-2">
        <label class="relative min-w-[180px] max-w-[320px] flex-1">
          <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <input
            ref="search"
            v-model="words"
            type="search"
            class="h-8 w-full border bg-card pl-8 pr-2 text-[13px] placeholder:text-faint"
            placeholder="Find a branch"
            aria-label="Find a branch"
            @keydown.esc="words = ''"
          />
        </label>
        <span class="flex-1" />
        <Button v-if="finished.length" variant="outline" size="sm" :disabled="busy" data-testid="clean-up" @click="cleaning = true">
          <Brush /> Clean up {{ finished.length }}
        </Button>
        <Button size="sm" :disabled="busy || !snapshot?.status.head" @click="create()"><Plus /> New branch</Button>
      </div>

      <AsyncState :loading="loading" :error="error" :empty="!groups.length" @retry="load">
        <template #empty>
          <EmptyState
            class="mt-5"
            :icon="GitBranch"
            :title="words ? `No branch matches “${words}”` : 'No branches yet'"
            :description="words ? 'Check the spelling, or fetch to see new branches of the remote.' : 'The first commit makes the first one.'"
          >
            <Button v-if="words" variant="outline" size="sm" @click="words = ''">Show all branches</Button>
          </EmptyState>
        </template>
        <section v-for="group in groups" :key="group.title" class="mt-6">
          <h3 class="eyebrow mb-2">
            {{ group.title }} <span class="ml-1 font-mono text-faint">{{ group.branches.length }}</span>
          </h3>
          <ul class="divide-y border bg-card">
            <li v-for="branch in group.branches" :key="branch.name" class="group flex min-h-[54px] items-center gap-3 py-2 pl-4 pr-2">
              <component
                :is="branch.remote ? Cloud : GitBranch"
                class="size-4 shrink-0"
                :class="branch.current ? 'text-brand' : 'text-faint'"
              />
              <div class="min-w-0 flex-1">
                <p class="flex items-center gap-2">
                  <RouterLink
                    :to="{ path: `/git/${repo.id}/history`, query: branch.current ? {} : { from: branch.name } }"
                    class="min-w-0 truncate font-mono text-[13px] hover:underline"
                    :class="branch.current && 'font-semibold'"
                    >{{ branch.name }}</RouterLink
                  >
                  <span v-if="branch.current" class="shrink-0 border border-brand/50 bg-selected px-1.5 text-[11px] leading-[17px]">Here now</span>
                  <span v-if="branch.elsewhere" class="shrink-0 text-[11.5px] text-muted-foreground" :title="branch.elsewhere">In another folder</span>
                </p>
                <p class="mt-0.5 truncate text-[12px] text-muted-foreground" :title="branch.subject">
                  {{ humaniseAgo(branch.date) }} by {{ branch.author }}: {{ branch.subject }}
                </p>
              </div>
              <div class="hidden w-[170px] shrink-0 text-right text-[12px] text-muted-foreground lg:block">
                <template v-if="branch.gone">Deleted on the remote</template>
                <template v-else-if="branch.ahead || branch.behind">
                  <span v-if="branch.ahead" class="font-mono" :title="`${many(branch.ahead, 'commit')} to push`">↑{{ branch.ahead }}</span>
                  <span v-if="branch.behind" class="ml-2 font-mono" :title="`${many(branch.behind, 'commit')} to pull`">↓{{ branch.behind }}</span>
                </template>
                <template v-else-if="branch.merged && !isKept(branch) && !branch.current">Merged into {{ base }}</template>
                <template v-else-if="branch.upstream">Up to date</template>
                <template v-else-if="!branch.remote">Only here</template>
              </div>
              <Button
                v-if="!branch.current"
                variant="ghost"
                size="sm"
                class="px-2.5"
                :disabled="busy || Boolean(branch.elsewhere)"
                @click="repo.act({ do: 'switch', branch: branch.name })"
              >
                <ArrowRight /> Switch
              </Button>
              <span v-else class="w-[84px] shrink-0" aria-hidden="true" />
              <DropdownMenu>
                <DropdownMenuTrigger as-child>
                  <Button variant="ghost" size="sm" class="w-8 px-0 text-muted-foreground" :aria-label="`More for ${branch.name}`" title="More">
                    <EllipsisVertical />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" class="w-64">
                  <DropdownMenuItem @select="router.push({ path: `/git/${repo.id}/history`, query: { from: branch.name } })">
                    <History class="size-4" /> See its history
                  </DropdownMenuItem>
                  <DropdownMenuItem :disabled="busy" @select="create(branch)"><Plus class="size-4" /> New branch from it</DropdownMenuItem>
                  <DropdownMenuItem
                    v-if="!branch.current && current"
                    :disabled="busy || Boolean(snapshot?.operation)"
                    @select="repo.act({ do: 'merge', branch: branch.name })"
                  >
                    <GitMerge class="size-4" /> <span class="min-w-0 truncate">Merge into {{ current }}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    v-if="!branch.remote && snapshot?.remotes.length && local.length > 1"
                    :disabled="busy"
                    @select="promoting = branch.name"
                  >
                    <Rocket class="size-4" /> Promote to another branch
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    v-if="hosting && (branch.upstream || branch.remote) && !branch.gone && withoutRemote(branch) !== base"
                    @select="openInBrowser(hosting.request(withoutRemote(branch), base))"
                  >
                    <ExternalLink class="size-4" /> Open a {{ hosting.requestName }}
                  </DropdownMenuItem>
                  <template v-if="!isKept(branch) || !branch.remote">
                    <DropdownMenuSeparator />
                    <DropdownMenuItem v-if="!branch.remote" :disabled="busy" @select="renaming = branch.name">
                      <Pencil class="size-4" /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      v-if="!isKept(branch) && !branch.current && !branch.elsewhere"
                      :disabled="busy"
                      class="text-destructive focus:bg-destructive/10 focus:text-destructive"
                      @select="askDelete(branch)"
                    >
                      <Trash2 class="size-4" /> Delete
                    </DropdownMenuItem>
                  </template>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          </ul>
        </section>
      </AsyncState>
    </div>

    <BranchDialog v-model:open="creating" :repo="repo" :from="start" />
    <BranchDialog :open="renaming !== null" :repo="repo" :rename="renaming" @update:open="renaming = null" />
    <PromoteDialog :repo="repo" :from="promoting" :branches="local" @close="promoting = null" />
    <ConfirmDialog
      v-model:open="askingDelete"
      :title="`Delete ${deleting?.name}?`"
      confirm-label="Delete branch"
      tone="danger"
      :icon="Trash2"
      @confirm="remove"
    >
      <template v-if="deleting?.remote">
        It is deleted on {{ deleting.remote }}, for everyone. Cipi removes the previews of a branch when it is gone there.
      </template>
      <template v-else>
        {{ deleting?.merged ? `Its work is in ${base ?? "another branch"}.` : "It is deleted on this computer only, unless you say so below." }}
        <label v-if="deleting?.upstream && !deleting.gone" class="mt-3 flex items-center gap-2 text-foreground">
          <input v-model="alsoRemote" type="checkbox" class="size-3.5 accent-[hsl(var(--live))]" />
          Delete {{ deleting.upstream }} too, for everyone
        </label>
      </template>
    </ConfirmDialog>
    <ConfirmDialog
      v-model:open="cleaning"
      :title="`Delete ${many(finished.length, 'finished branch', 'finished branches')}?`"
      confirm-label="Delete them"
      tone="danger"
      :icon="Brush"
      @confirm="clean"
    >
      Their work is in {{ base ?? "the main branch" }} already, so nothing is lost. The remote is not touched.
      <ul class="mt-2 max-h-40 overflow-y-auto font-mono text-xs">
        <li v-for="branch in finished" :key="branch.name" class="truncate">{{ branch.name }}</li>
      </ul>
    </ConfirmDialog>
  </div>
</template>
