<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { Download, FolderGit2, FolderPlus, LayoutList, Plus, Search } from "lucide-vue-next";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import type { Repository } from "./api";
import CloneDialog from "./components/CloneDialog.vue";
import RepoLink from "./components/RepoLink.vue";
import { addFolder, createRepository } from "./lib/adding";
import { onAsk } from "./lib/requests";
import { useWatching } from "./lib/useWatching";
import { useRepositories } from "./store";

/** The repositories, the sites' first. It is always on screen in this area, so
 *  it is also what keeps the list fresh and what answers "clone" and "add". */
const { fromSites, added, repositories, withoutSites, refresh } = useRepositories();
const router = useRouter();

const words = ref("");
const cloning = ref(false);
const matching = (list: Repository[]): Repository[] =>
  list.filter((r) => r.name.toLowerCase().includes(words.value.trim().toLowerCase()));
const groups = computed(() =>
  [
    { label: "Local sites", list: matching(fromSites.value) },
    { label: "Added", list: matching(added.value) },
  ].filter((g) => g.list.length),
);
const searchable = computed(() => (repositories.value?.length ?? 0) > 8);

onMounted(() => void refresh());
useWatching(refresh, 30_000);

const go = (repository: Repository | null): void => {
  if (repository) void router.push(`/git/${repository.id}`);
};
const stops = [onAsk("clone", () => (cloning.value = true)), onAsk("add", () => void addFolder().then(go))];
onBeforeUnmount(() => stops.forEach((stop) => stop()));

function openFirst(): void {
  go(groups.value[0]?.list[0] ?? null);
  words.value = "";
}
</script>

<template>
  <NavPanel title="Git">
    <template #header-end>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            class="-mr-2 grid size-7 place-items-center text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="Add a repository"
            title="Add a repository"
            data-testid="add-repository"
          >
            <Plus class="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-56">
          <DropdownMenuItem @select="cloning = true"><Download class="size-4" /> Clone from an address</DropdownMenuItem>
          <DropdownMenuItem @select="addFolder().then(go)"><FolderPlus class="size-4" /> Add a folder</DropdownMenuItem>
          <DropdownMenuItem @select="createRepository().then(go)"><FolderGit2 class="size-4" /> Start one in a folder</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </template>

    <NavGroup :items="[{ to: '/git', label: 'All repositories', icon: LayoutList, exact: true }]" />
    <label v-if="searchable" class="relative mx-4 mt-3 block">
      <Search class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
      <input
        v-model="words"
        type="search"
        class="h-7 w-full border bg-background pl-7 pr-2 text-[12.5px] placeholder:text-faint"
        placeholder="Find"
        aria-label="Find a repository"
        @keydown.esc="words = ''"
        @keydown.enter.prevent="openFirst"
      />
    </label>
    <NavGroup v-for="group in groups" :key="group.label" :label="group.label" :items="[]">
      <ul>
        <li v-for="repository in group.list" :key="repository.id"><RepoLink :repository="repository" /></li>
      </ul>
    </NavGroup>
    <p v-if="words && !groups.length" class="px-5 pt-5 text-[12.5px] text-muted-foreground">No repository matches.</p>
    <p v-if="withoutSites" class="px-5 pt-5 text-[12px] leading-relaxed text-muted-foreground">
      The local environment is not running, so the repositories of your sites are not here.
    </p>
  </NavPanel>
  <CloneDialog v-model:open="cloning" @done="go" />
</template>
