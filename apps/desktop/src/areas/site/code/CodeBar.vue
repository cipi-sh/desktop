<script setup lang="ts">
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, ExternalLink, FolderOpen, SquareTerminal, TextCursorInput } from "lucide-vue-next";
import { computed } from "vue";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useIdes } from "@/composables/useIdes";
import type { IdeChoice } from "@/lib/ideChoice";
import { isMac } from "@/lib/shortcuts/platform";

import { shown } from "./commands";
import type { OutlineLine } from "./engineApi";
import KindIcon from "./KindIcon.vue";

/** Where the file is, what the cursor is in, and the way out to another
 *  editor. */
const props = defineProps<{ path: string; inside: OutlineLine[]; choice: IdeChoice; canBack: boolean; canForward: boolean }>();
const emit = defineEmits<{ back: []; forward: []; go: [OutlineLine]; outside: [app?: string] }>();

const mac = isMac();
const { installedIdes } = useIdes();
const folders = computed(() => props.path.split("/").slice(0, -1).join(" › "));
const name = computed(() => props.path.split("/").pop() ?? "");
const label = computed(() => (props.choice.kind === "ide" ? `Open in ${props.choice.label}` : "Open in your text editor"));
const key = (id: string): string => shown(id, mac);
const ARROW = "grid size-6 shrink-0 place-items-center text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground disabled:opacity-35";
</script>

<template>
  <div class="flex h-8 shrink-0 items-center gap-1 border-b bg-card pl-1.5 text-xs text-muted-foreground" data-testid="code-bar">
    <button type="button" :class="ARROW" :disabled="!canBack" aria-label="Back" :title="`Back to where you were ${key('back')}`" data-testid="code-back" @click="emit('back')"><ArrowLeft class="size-3.5" /></button>
    <button type="button" :class="ARROW" :disabled="!canForward" aria-label="Forward" :title="`Forward again ${key('forward')}`" @click="emit('forward')"><ArrowRight class="size-3.5" /></button>
    <nav aria-label="Where you are" class="ml-1 flex min-w-0 flex-1 items-center overflow-hidden whitespace-nowrap" :title="path">
      <template v-if="folders"><span class="min-w-0 shrink-[20] truncate [direction:rtl]"><bdi>{{ folders }}</bdi></span><ChevronRight class="size-3 shrink-0 text-faint" /></template>
      <span class="min-w-0 shrink-[4] truncate text-foreground">{{ name }}</span>
      <template v-for="line in inside" :key="`${line.line}-${line.name}`">
        <ChevronRight class="size-3 shrink-0 text-faint" />
        <button type="button" class="flex min-w-0 items-center gap-1 px-1 hover:bg-accent hover:text-foreground" @click="emit('go', line)"><KindIcon :kind="line.kind" /><span class="truncate">{{ line.name }}</span></button>
      </template>
    </nav>
    <div class="flex h-full shrink-0 items-stretch border-l">
      <button type="button" class="flex items-center gap-1.5 px-3 font-medium text-foreground hover:bg-accent" :title="`At this line ${key('outside')}`" data-testid="open-outside" @click="emit('outside')"><ExternalLink class="size-3.5" />{{ label }}</button>
      <DropdownMenu>
        <DropdownMenuTrigger as-child><button type="button" class="grid w-7 place-items-center border-l hover:bg-accent" aria-label="Open in something else" data-testid="open-outside-more"><ChevronDown class="size-3.5" /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-60">
          <DropdownMenuItem v-for="ide in installedIdes" :key="ide.id" @select="emit('outside', ide.id)"><ExternalLink class="size-3.5" />{{ ide.label }}</DropdownMenuItem>
          <DropdownMenuSeparator v-if="installedIdes.length" />
          <DropdownMenuItem @select="emit('outside', 'text')"><TextCursorInput class="size-3.5" />Text editor of the computer</DropdownMenuItem>
          <DropdownMenuItem @select="emit('outside', 'terminal')"><SquareTerminal class="size-3.5" />Terminal of the computer</DropdownMenuItem>
          <DropdownMenuItem @select="emit('outside', 'folder')"><FolderOpen class="size-3.5" />{{ mac ? "Show in Finder" : "Show in its folder" }}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </div>
</template>
