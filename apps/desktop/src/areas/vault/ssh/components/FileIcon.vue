<script setup lang="ts">
import { File, FileArchive, FileCode, FileCog, FileImage, FileText, Folder, FolderSymlink, Link2Off } from "lucide-vue-next";
import { computed } from "vue";

import { cn } from "@/lib/utils";

import type { FileEntry } from "../api";
import { isFolder } from "../lib";

const props = defineProps<{ entry: FileEntry }>();

const BY_ENDING: [RegExp, typeof File][] = [
  [/\.(zip|gz|tgz|xz|bz2|zst|tar|7z|rar)$/i, FileArchive],
  [/\.(png|jpe?g|gif|webp|svg|ico|avif)$/i, FileImage],
  [/\.(php|js|ts|vue|css|scss|html?|py|rb|go|rs|sh|sql|json|xml|twig|c|h)$/i, FileCode],
  [/(^\.env.*|\.(ya?ml|toml|ini|conf|cnf|lock|service|config))$/i, FileCog],
  [/\.(txt|md|log|csv)$/i, FileText],
];
const folder = computed(() => isFolder(props.entry));
const icon = computed(() => {
  if (props.entry.kind === "folder") return Folder;
  if (props.entry.link) return folder.value ? FolderSymlink : props.entry.link.kind === null ? Link2Off : File;
  return BY_ENDING.find(([ending]) => ending.test(props.entry.name))?.[1] ?? File;
});
</script>

<template>
  <component
    :is="icon"
    :class="cn('size-4 shrink-0', folder ? 'fill-current/20 text-brand' : 'text-muted-foreground')"
    aria-hidden="true"
  />
</template>
