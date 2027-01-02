<script setup lang="ts">
import { ChevronRight, ChevronsUpDown, ChevronDown, Globe, Laptop } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";
import { useRouter } from "vue-router";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useLocalNav } from "@/composables/useLocalNav";
import { useTld } from "@/composables/useTld";
import type { SiteEntry } from "@/ipc/types";
import { byName } from "@/lib/byName";
import { siteHost } from "@/lib/siteUrl";

/**
 * Where a site is: Local, its sites, this one. The page of a site has all the
 * room for its work, without the column of Local, so the way back to every page
 * of it is here, in the place where the column begins.
 */
const props = defineProps<{ name: string; title: string; sites: readonly SiteEntry[] }>();
const emit = defineEmits<{ site: [name: string] }>();

const router = useRouter();
const tld = useTld();
const groups = useLocalNav();

const words = ref("");
const field = ref<HTMLInputElement | null>(null);
const listed = computed(() => {
  const wanted = words.value.trim().toLowerCase();
  return props.sites.filter((s) => siteHost(s, tld.value).toLowerCase().includes(wanted)).sort(byName);
});
function onSwitch(open: boolean): void {
  words.value = "";
  if (open) void nextTick(() => setTimeout(() => field.value?.focus()));
}
function first(): void {
  const [site] = listed.value;
  if (site && words.value.trim()) emit("site", site.name);
}

const STEP = "flex h-8 shrink-0 items-center gap-1.5 px-2 text-[13.5px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground data-[state=open]:bg-secondary data-[state=open]:text-foreground";
</script>

<template>
  <nav class="-ml-3.5 flex min-w-0 items-center" aria-label="Where this site is" data-testid="site-trail">
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <button type="button" :class="STEP" title="The pages of Local" data-testid="trail-local"><Laptop class="size-4" />Local<ChevronDown class="size-3.5 text-faint" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="w-56">
        <template v-for="(group, i) in groups" :key="group.id">
          <DropdownMenuSeparator v-if="i" />
          <p v-if="group.label" class="eyebrow px-2 pb-1 pt-1.5">{{ group.label }}</p>
          <DropdownMenuItem v-for="item in group.items" :key="item.to" class="text-[13px]" @select="router.push(item.to)">
            <component :is="item.icon" class="size-4 text-muted-foreground" />
            <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
            <span v-if="item.badge" class="bg-secondary px-1.5 font-mono text-[11px] leading-[18px]">{{ item.badge > 99 ? "99+" : item.badge }}</span>
            <span v-else-if="item.warn" class="size-2 bg-warning" :title="item.warnTitle" />
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenu>
    <ChevronRight class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
    <button type="button" :class="STEP" title="All the sites" data-testid="trail-sites" @click="router.push('/sites')"><Globe class="size-4" />{{ $t("nav.sites") }}<span v-if="sites.length" class="bg-secondary px-1.5 font-mono text-[11px] leading-[18px] text-foreground">{{ sites.length }}</span></button>
    <ChevronRight class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
    <DropdownMenu @update:open="onSwitch">
      <DropdownMenuTrigger as-child>
        <button type="button" :class="[STEP, 'min-w-0 !shrink text-base']" title="Another site" data-testid="switch-site">
          <h2 class="min-w-0 truncate font-semibold tracking-[-0.2px] text-foreground">{{ title }}</h2><ChevronsUpDown class="size-3.5 shrink-0 text-faint" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="w-72">
        <input ref="field" v-model="words" class="mb-1 h-8 w-full border-b bg-transparent px-2 text-[13px] outline-none" placeholder="Find a site" aria-label="Find a site" @keydown.stop @keydown.enter="first" />
        <div class="scrollbar-slim max-h-[60vh] overflow-y-auto">
          <DropdownMenuItem v-for="s in listed" :key="s.name" class="text-[13px]" :class="s.name === name && 'bg-selected font-medium'" @select="emit('site', s.name)">{{ siteHost(s, tld) }}</DropdownMenuItem>
          <p v-if="!listed.length" class="px-2 py-2 text-[13px] text-muted-foreground">No site has this name.</p>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  </nav>
</template>
