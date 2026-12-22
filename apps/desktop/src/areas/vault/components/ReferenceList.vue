<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import { RouterLink } from "vue-router";

import type { Reference } from "../api";
import { useItemLink } from "../useItemRoute";
import KindTile from "./KindTile.vue";

/** Links to other items: what this one uses, or what uses it. */
defineProps<{ title: string; items: readonly Reference[] }>();
const linkTo = useItemLink();
</script>

<template>
  <section>
    <h4 class="mb-2 text-[13px] font-semibold">{{ title }}</h4>
    <ul class="border bg-card">
      <li v-for="item in items" :key="item.id" class="border-b last:border-b-0">
        <RouterLink
          :to="linkTo(item.id)"
          class="flex h-11 items-center gap-3 px-2.5 text-[13.5px] hover:bg-accent/50 focus-visible:outline-offset-[-2px]"
        >
          <KindTile :kind="item.kind" size="sm" />
          <span class="min-w-0 flex-1 truncate font-medium">{{ item.name }}</span>
          <ChevronRight class="size-4 shrink-0 text-faint" aria-hidden="true" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>
