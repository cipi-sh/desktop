<script setup lang="ts">
import { Cloud, GitBranch, Tag } from "lucide-vue-next";

import type { RefName } from "../api";

/** The branches and tags that point at a commit. */
defineProps<{ refs: readonly RefName[] }>();

const ICONS = { branch: GitBranch, remote: Cloud, tag: Tag };
</script>

<template>
  <span v-if="refs.length" class="inline-flex min-w-0 flex-wrap gap-1">
    <span
      v-for="ref in refs"
      :key="ref.kind + ref.name"
      class="inline-flex h-[18px] min-w-0 max-w-[180px] items-center gap-1 border px-1.5 font-mono text-[10.5px]"
      :class="ref.current ? 'border-brand/50 bg-selected text-foreground' : 'text-muted-foreground'"
      :title="ref.name"
    >
      <component :is="ICONS[ref.kind]" class="size-2.5 shrink-0" aria-hidden="true" />
      <span class="truncate">{{ ref.name }}</span>
    </span>
  </span>
</template>
