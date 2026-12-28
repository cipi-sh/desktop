<script setup lang="ts">
import { Search } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";

import { findTools, GROUPS } from "../tools";

/** Every tool, with what it is for. Enter opens the first one found. */
const router = useRouter();
const words = ref("");
const found = computed(() => findTools(words.value));
const groups = computed(() => GROUPS.map((g) => ({ ...g, tools: found.value.filter((t) => t.group === g.id) })).filter((g) => g.tools.length));

function openFirst(): void {
  const [first] = groups.value.flatMap((g) => g.tools);
  if (first) void router.push(`/toolbox/${first.id}`);
}
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="All tools" docs="/guide/toolbox" />
    <main class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-5xl space-y-8 px-6 py-6">
        <label class="relative block max-w-md">
          <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
          <input
            v-model="words"
            type="search"
            class="h-9 w-full border bg-background pl-9 pr-3 text-sm placeholder:text-faint"
            placeholder="base64, dns, cron…"
            aria-label="Find a tool"
            @keydown.enter.prevent="openFirst"
            @keydown.esc="words = ''"
          />
        </label>
        <section v-for="group in groups" :key="group.id">
          <h3 class="mb-3 font-display text-[15px] font-semibold">{{ group.title }}</h3>
          <ul class="-mb-px -mr-px grid grid-cols-1 overflow-hidden border-l border-t sm:grid-cols-2 xl:grid-cols-3">
            <li v-for="tool in group.tools" :key="tool.id" class="border-b border-r bg-card">
              <RouterLink :to="`/toolbox/${tool.id}`" class="flex h-full gap-3 px-4 py-3.5 transition-colors hover:bg-muted focus-visible:outline-offset-[-2px]" :data-testid="`tool-${tool.id}`">
                <component :is="tool.icon" class="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                <span class="min-w-0">
                  <span class="block text-[13.5px] font-semibold">{{ tool.title }}</span>
                  <span class="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{{ tool.hint }}</span>
                </span>
              </RouterLink>
            </li>
          </ul>
        </section>
        <p v-if="!groups.length" class="text-[13px] text-muted-foreground">No tool answers to these words.</p>
      </div>
    </main>
  </div>
</template>
