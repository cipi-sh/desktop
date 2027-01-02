<script setup lang="ts">
import { Search, X } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import type { NavItem } from "@/components/shell/types";

import { findSettings, pathOf, SECTIONS, sectionOf, settingRoute, type Section } from "./sections";
import { useNotices } from "./useNotices";

const router = useRouter();
const { loadAutostart, on } = useNotices();
onMounted(() => void loadAutostart());

const query = ref("");
const found = computed(() => findSettings(query.value));
const searching = computed(() => query.value.trim() !== "");

const item = (s: Section): NavItem => {
  const [notice] = on(s.id);
  return { to: pathOf(s.id), label: s.label, icon: s.icon, warn: notice !== undefined, warnTitle: notice?.title };
};
const groups = computed(() => (["Cipi", "Assistants", "Local environment", ""] as const).map((label) => ({ label, items: SECTIONS.filter((s) => s.group === label).map(item) })));

function first(): void {
  const [one] = found.value;
  if (one) void router.push(settingRoute(one));
}
</script>

<template>
  <NavPanel :title="$t('nav.settings')">
    <template #search>
      <label class="flex h-8 items-center gap-2 border border-input bg-card px-2.5 focus-within:border-brand">
        <Search class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
        <input v-model="query" class="min-w-0 flex-1 bg-transparent text-[13px] outline-none" placeholder="Find a setting" aria-label="Find a setting" data-testid="find-setting" @keydown.enter="first" @keydown.esc="query = ''" />
        <button v-if="query" type="button" class="text-faint hover:text-foreground" aria-label="Clear" @click="query = ''"><X class="size-3.5" /></button>
      </label>
    </template>
    <ul v-if="searching" class="pt-3" aria-label="Settings found" data-testid="settings-found">
      <li v-for="s in found" :key="s.id">
        <RouterLink :to="settingRoute(s)" class="block border-l-[3px] border-transparent py-1.5 pl-[17px] pr-4 hover:bg-secondary focus-visible:outline-offset-[-2px]">
          <span class="block text-[13.5px] leading-snug">{{ s.label }}</span><span class="block text-xs text-muted-foreground">{{ sectionOf(s.section)?.label }}</span>
        </RouterLink>
      </li>
      <li v-if="!found.length" class="px-5 py-2 text-[13px] text-muted-foreground">No setting with these words.</li>
    </ul>
    <template v-else><NavGroup v-for="g in groups" :key="g.label" :label="g.label || undefined" :items="g.items" :class="!g.label && 'mt-2'" /></template>
  </NavPanel>
</template>
