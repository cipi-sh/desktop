<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { ChevronDown, Copy, ExternalLink, FileCode2, FolderOpen, FolderX, GitPullRequest, Globe, Link, Pencil, SquareTerminal } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isMac } from "@/lib/shortcuts/platform";
import { openInBrowser } from "@/ipc/client";

import type { Repository } from "../api";
import { copyText, openEditor, openTerminal, reveal } from "../lib/open";
import type { Repo } from "../useRepo";

/** Where else to look at the repository. */
const props = defineProps<{ repo: Repo; repository: Repository }>();
defineEmits<{ remote: []; forget: [] }>();
const router = useRouter();

const hosting = computed(() => props.repo.hosting.value);
const branch = computed(() => props.repo.snapshot.value?.status.branch ?? null);
const base = computed(() => props.repo.snapshot.value?.default_branch ?? null);
const published = computed(() => Boolean(props.repo.snapshot.value?.status.upstream) && !props.repo.snapshot.value?.status.upstream_gone);
const remote = computed(() => props.repo.snapshot.value?.remotes[0]);
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button variant="outline" size="sm" class="gap-1.5 px-2.5" data-testid="open-menu">Open <ChevronDown class="!size-3.5 text-faint" /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-64">
      <DropdownMenuItem @select="openEditor(repository)"><FileCode2 class="size-4" /> In the editor</DropdownMenuItem>
      <DropdownMenuItem @select="openTerminal(repository)"><SquareTerminal class="size-4" /> In the terminal</DropdownMenuItem>
      <DropdownMenuItem @select="reveal(repository)"><FolderOpen class="size-4" /> {{ isMac() ? "In Finder" : "In the file manager" }}</DropdownMenuItem>
      <DropdownMenuItem v-for="site in repository.sites" :key="site" @select="router.push(`/sites/${encodeURIComponent(site)}`)">
        <Globe class="size-4" /> <span class="min-w-0 truncate">The site {{ site }}</span>
      </DropdownMenuItem>
      <template v-if="hosting">
        <DropdownMenuSeparator />
        <DropdownMenuItem @select="openInBrowser(branch && published ? hosting.branch(branch) : hosting.home)">
          <ExternalLink class="size-4" /> On {{ hosting.name }}
        </DropdownMenuItem>
        <DropdownMenuItem v-if="branch && published && branch !== base" @select="openInBrowser(hosting.request(branch, base))">
          <GitPullRequest class="size-4" /> New {{ hosting.requestName }}
        </DropdownMenuItem>
      </template>
      <DropdownMenuSeparator />
      <DropdownMenuItem v-if="remote" @select="copyText(remote.url, 'Address')"><Copy class="size-4" /> Copy the address of {{ remote.name }}</DropdownMenuItem>
      <DropdownMenuItem @select="$emit('remote')">
        <component :is="remote ? Pencil : Link" class="size-4" /> {{ remote ? `Change ${remote.name}` : "Add a remote" }}
      </DropdownMenuItem>
      <DropdownMenuItem v-if="repository.added && !repository.sites.length" @select="$emit('forget')">
        <FolderX class="size-4" /> Remove from this list
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
