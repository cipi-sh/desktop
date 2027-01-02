<script setup lang="ts">
import {
  Braces, Database, FileCode2, FileCog, FileImage, FileLock2, FileText, FileType2, Folder, FolderOpen, Palette, ScrollText, SquareTerminal,
} from "lucide-vue-next";
import { computed } from "vue";

import { languageOf } from "./languages";
import { isImage } from "./paths";

const props = defineProps<{ path: string; folder?: boolean; open?: boolean }>();

const ICONS = {
  PHP: { icon: FileCode2, tone: "text-info" },
  Blade: { icon: FileCode2, tone: "text-destructive" },
  JavaScript: { icon: Braces, tone: "text-warning" },
  TypeScript: { icon: Braces, tone: "text-info" },
  Vue: { icon: FileCode2, tone: "text-success" },
  CSS: { icon: Palette, tone: "text-info" },
  HTML: { icon: FileCode2, tone: "text-warning" },
  JSON: { icon: Braces, tone: "text-faint" },
  YAML: { icon: FileCog, tone: "text-faint" },
  Markdown: { icon: ScrollText, tone: "text-faint" },
  XML: { icon: FileType2, tone: "text-faint" },
  SQL: { icon: Database, tone: "text-faint" },
  Shell: { icon: SquareTerminal, tone: "text-faint" },
  Environment: { icon: FileLock2, tone: "text-warning" },
  Configuration: { icon: FileCog, tone: "text-faint" },
  Dockerfile: { icon: FileCog, tone: "text-info" },
  Rust: { icon: FileCode2, tone: "text-warning" },
  Go: { icon: FileCode2, tone: "text-info" },
  Python: { icon: FileCode2, tone: "text-info" },
  Ruby: { icon: FileCode2, tone: "text-destructive" },
  Java: { icon: FileCode2, tone: "text-warning" },
  Twig: { icon: FileCode2, tone: "text-success" },
  Text: { icon: FileText, tone: "text-faint" },
} as const;

const shown = computed(() => {
  if (props.folder) return { icon: props.open ? FolderOpen : Folder, tone: "text-muted-foreground" };
  if (isImage(props.path)) return { icon: FileImage, tone: "text-success" };
  return ICONS[languageOf(props.path)];
});
</script>

<template>
  <component :is="shown.icon" class="size-3.5 shrink-0" :class="shown.tone" aria-hidden="true" />
</template>
