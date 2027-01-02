<script setup lang="ts">
import { Box, Braces, CircleDot, CircuitBoard, FileCode2, Hash, ListOrdered, Package, Parentheses, Puzzle, Shapes, Type, Variable } from "lucide-vue-next";
import { computed } from "vue";

import type { Kind } from "./engineApi";

/** What something is, as a picture: a class, a method, a property. */
const props = defineProps<{ kind: Kind | null }>();

const ICONS = {
  class: { icon: Box, tone: "text-brand" },
  struct: { icon: Box, tone: "text-brand" },
  interface: { icon: Shapes, tone: "text-success" },
  trait: { icon: Puzzle, tone: "text-success" },
  enum: { icon: ListOrdered, tone: "text-warning" },
  case: { icon: CircleDot, tone: "text-warning" },
  type: { icon: Type, tone: "text-success" },
  module: { icon: Package, tone: "text-faint" },
  function: { icon: Parentheses, tone: "text-info" },
  method: { icon: Parentheses, tone: "text-info" },
  macro: { icon: CircuitBoard, tone: "text-info" },
  property: { icon: Braces, tone: "text-muted-foreground" },
  constant: { icon: Hash, tone: "text-warning" },
  variable: { icon: Variable, tone: "text-muted-foreground" },
  file: { icon: FileCode2, tone: "text-faint" },
} as const;
const shown = computed(() => ICONS[props.kind ?? "file"]);
</script>

<template>
  <component :is="shown.icon" class="size-3.5 shrink-0" :class="shown.tone" aria-hidden="true" />
</template>
