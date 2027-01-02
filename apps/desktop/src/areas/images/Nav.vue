<script setup lang="ts">
import { Images, ImagePlus, Plus, Shrink } from "lucide-vue-next";
import { computed } from "vue";
import { useRoute } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import Button from "@/components/ui/Button.vue";

import { useImages } from "./store";
import { useOpen } from "./useOpen";

/** The pictures that are open, and where the others are. */
const { list, isDirty, beat } = useImages();
const { choose } = useOpen();
const { sites } = useSites();
const route = useRoute();
const open = computed(() => {
  void beat.value;
  return list.value.map((p) => ({ id: p.id, name: p.name, thumb: p.thumb, site: p.place?.site, dirty: isDirty(p) }));
});
</script>

<template>
  <NavPanel title="Images">
    <template #header-end><Button variant="ghost" size="icon" class="-mr-2 size-8 text-muted-foreground" aria-label="Open a picture" title="Open a picture" @click="choose()"><Plus /></Button></template>
    <NavGroup :items="[{ to: '/images', label: 'Open a picture', icon: ImagePlus, exact: true }, { to: '/images/many', label: 'Many at once', icon: Shrink }]" />
    <template v-if="open.length">
      <p class="eyebrow px-5 pb-1.5 pt-5">Open</p>
      <ul>
        <li v-for="p in open" :key="p.id"><RouterLink :to="`/images/edit/${p.id}`" class="flex h-11 items-center gap-2.5 border-l-[3px] border-transparent pl-[17px] pr-4 text-[13px] hover:bg-accent/60" :class="route.params.id === p.id ? '!border-live bg-selected font-medium' : 'text-muted-foreground'" :aria-current="route.params.id === p.id ? 'page' : undefined"><span class="size-7 shrink-0 border bg-muted bg-contain bg-center bg-no-repeat" :style="{ backgroundImage: `url(${p.thumb})` }" /><span class="min-w-0 flex-1 truncate">{{ p.name }}<span v-if="p.site" class="block truncate text-[11.5px] font-normal text-faint">{{ p.site }}</span></span><span v-if="p.dirty" class="size-1.5 shrink-0 bg-warning" title="Not saved" /></RouterLink></li>
      </ul>
    </template>
    <NavGroup v-if="sites.length" label="In your sites" :items="sites.map((s) => ({ to: `/images/site/${s.name}`, label: s.name, icon: Images }))" />
  </NavPanel>
</template>
