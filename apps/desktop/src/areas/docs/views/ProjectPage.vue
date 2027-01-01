<script setup lang="ts">
import { AppWindow } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useSites } from "@/areas/toolbox/lib/useSites";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";

import Workspace from "../Workspace.vue";

/** The docs of one project, from the list of this area. */
const route = useRoute();
const router = useRouter();
const { sites, urlOf, ready } = useSites();
const name = computed(() => String(route.params.name ?? ""));
const site = computed(() => sites.value.find((s) => s.name === name.value) ?? null);
const settled = ref(false);
onMounted(() => void ready.finally(() => (settled.value = true)));
const open = (id: string, at?: string): void => void router.push({ path: `/docs/${encodeURIComponent(name.value)}${id ? `/${id}` : ""}`, query: at ? { at } : {} });
const code = (path: string, line?: number): void => void router.push({ name: "site", params: { name: name.value, tab: "code" }, query: { path, ...(line ? { line: String(line) } : {}) } });
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader :title="name" docs="/guide/docs"><template v-if="site" #actions><Button variant="outline" size="sm" @click="router.push(`/sites/${name}`)"><AppWindow />Open the site's page</Button></template></PageHeader>
    <Workspace v-if="site" :key="site.name" class="flex-1" :site="site" :url="urlOf(site)" :page="String(route.params.page ?? '')" :anchor="typeof route.query.at === 'string' ? route.query.at : undefined" @open="open" @code="code" />
    <EmptyState v-else-if="settled" page title="This project is not here any more" description="It was removed, or Cipi is not running."><Button variant="outline" @click="router.push('/docs')">All the docs</Button></EmptyState>
  </div>
</template>
