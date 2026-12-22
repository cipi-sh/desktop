<script setup lang="ts">
import { Archive, Copy, EllipsisVertical, EyeOff, FileCode2, FolderOpen, History, Undo2 } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import type { Repository } from "../api";
import type { Entry } from "../lib/changes";
import { copyText, openEditor, reveal } from "../lib/open";

/** What else can be done with a changed file. */
defineProps<{ repository: Repository; entry: Entry; disabled?: boolean }>();
defineEmits<{ history: []; ignore: []; stash: []; discard: [] }>();
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button variant="ghost" size="sm" class="w-8 px-0 text-muted-foreground" aria-label="More for this file" title="More">
        <EllipsisVertical />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-60">
      <DropdownMenuItem v-if="entry.change !== 'deleted'" @select="openEditor(repository, entry.path)">
        <FileCode2 class="size-4" /> Open in editor
      </DropdownMenuItem>
      <DropdownMenuItem v-if="entry.change !== 'deleted'" @select="reveal(repository, entry.path)">
        <FolderOpen class="size-4" /> Show in folder
      </DropdownMenuItem>
      <DropdownMenuItem @select="copyText(entry.path, 'Path')"><Copy class="size-4" /> Copy path</DropdownMenuItem>
      <DropdownMenuItem v-if="entry.change !== 'untracked' && entry.change !== 'added'" @select="$emit('history')">
        <History class="size-4" /> History of this file
      </DropdownMenuItem>
      <template v-if="entry.section !== 'conflicts'">
        <DropdownMenuSeparator />
        <DropdownMenuItem :disabled="disabled" @select="$emit('stash')">
          <Archive class="size-4" /> Stash this file
        </DropdownMenuItem>
        <DropdownMenuItem v-if="entry.change === 'untracked'" :disabled="disabled" @select="$emit('ignore')">
          <EyeOff class="size-4" /> Add to .gitignore
        </DropdownMenuItem>
        <DropdownMenuItem
          v-if="entry.section === 'unstaged'"
          :disabled="disabled"
          class="text-destructive focus:bg-destructive/10 focus:text-destructive"
          @select="$emit('discard')"
        >
          <Undo2 class="size-4" /> {{ entry.change === "untracked" ? "Delete this file" : "Discard changes" }}
        </DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
