<script setup lang="ts">
import { ArrowLeft, ChevronsUpDown, Database, ExternalLink } from "lucide-vue-next";
import { computed, defineAsyncComponent, ref, watch, type Component } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useDaemon } from "@/composables/useDaemon";
import { usePoll } from "@/composables/usePoll";
import { useResource } from "@/composables/useResource";
import { useTld } from "@/composables/useTld";
import { openInBrowser, sitesAndParked } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { siteHost, siteUrl } from "@/lib/siteUrl";
import { toastOnError } from "@/lib/toastActions";

/** Everything about one site, without leaving the app. */
const TABS: { id: string; name: string; view: Component }[] = [
  { id: "setup", name: "Set up", view: defineAsyncComponent(() => import("./setup/SetupView.vue")) },
  { id: "brief", name: "Brief", view: defineAsyncComponent(() => import("@/areas/brief/views/SiteView.vue")) },
  { id: "tasks", name: "Tasks", view: defineAsyncComponent(() => import("@/areas/tasks/views/SiteView.vue")) },
  { id: "docs", name: "Docs", view: defineAsyncComponent(() => import("@/areas/docs/views/SiteView.vue")) },
  { id: "code", name: "Code", view: defineAsyncComponent(() => import("./code/CodeView.vue")) },
  { id: "env", name: ".env", view: defineAsyncComponent(() => import("./env/EnvView.vue")) },
  { id: "api", name: "API", view: defineAsyncComponent(() => import("@/areas/api/views/SiteView.vue")) },
  { id: "security", name: "Security", view: defineAsyncComponent(() => import("@/areas/security/views/SiteView.vue")) },
  { id: "online", name: "Online", view: defineAsyncComponent(() => import("./online/OnlineView.vue")) },
  { id: "settings", name: "Settings", view: defineAsyncComponent(() => import("./settings/SettingsView.vue")) },
];
const LAST = "cipi.site.tab";

const route = useRoute();
const router = useRouter();
const { report } = useDaemon();
const tld = useTld();
const { data, error, refresh } = useResource("sites", sitesAndParked);
usePoll(() => refresh(), 10_000);

const name = computed(() => String(route.params.name ?? ""));
const sites = computed(() => data.value?.sites ?? []);
const site = computed(() => sites.value.find((s) => s.name === name.value) ?? null);
const url = computed(() => (site.value ? siteUrl(site.value, report.value) : ""));
const tab = computed(() => TABS.find((t) => t.id === route.params.tab) ?? TABS.find((t) => t.id === "code"));

watch(
  () => [route.name, route.params.tab] as const,
  ([at, now]) => {
    if (at !== "site") return;
    if (now) localStorage.setItem(LAST, String(now));
    else void router.replace({ name: "site", params: { name: name.value, tab: localStorage.getItem(LAST) ?? "code" }, query: route.query });
  },
  { immediate: true },
);
const go = (id: string, query: Record<string, string> = {}): void => void router.push({ name: "site", params: { name: name.value, tab: id }, query });

/** What a link asks the code to show. */
const text = (key: string): string | null => (typeof route.query[key] === "string" && route.query[key] ? (route.query[key] as string) : null);
const goTo = computed(() => {
  const path = text("path");
  return path ? { path, line: Number(text("line")) || undefined } : null;
});
const arrived = (): void => void router.replace({ name: "site", params: route.params, query: {} });

const filter = ref("");
const others = computed(() => sites.value.filter((s) => s.name.includes(filter.value.trim().toLowerCase())).slice(0, 40));
const openDatabaseOf = async (s: SiteEntry): Promise<void> => (await import("./database")).openDatabaseOf(s);
const openSite = (): void => void toastOnError("Couldn't open the site", () => openInBrowser(url.value));
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader :title="site ? siteHost(site, tld) : name">
      <template #lead>
        <Button variant="ghost" size="icon" class="size-8 shrink-0 text-muted-foreground" aria-label="All the sites" title="All the sites" @click="router.push('/sites')"><ArrowLeft /></Button>
        <DropdownMenu @update:open="filter = ''">
          <DropdownMenuTrigger as-child>
            <Button variant="ghost" size="icon" class="size-8 shrink-0 text-muted-foreground" aria-label="Another site" title="Another site" data-testid="switch-site"><ChevronsUpDown /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" class="w-64">
            <input v-model="filter" class="mb-1 h-8 w-full border-b bg-transparent px-2 text-[13px] outline-none" placeholder="Find a site" aria-label="Find a site" @keydown.stop />
            <div class="scrollbar-slim max-h-72 overflow-y-auto">
              <DropdownMenuItem v-for="s in others" :key="s.name" class="text-[13px]" :class="s.name === name && 'bg-selected'" @select="router.push({ name: 'site', params: { name: s.name, tab: tab?.id } })">{{ siteHost(s, tld) }}</DropdownMenuItem>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </template>
      <template #actions>
        <Button v-if="site" size="sm" @click="openSite"><ExternalLink />Open</Button>
      </template>
    </PageHeader>
    <template v-if="site">
      <nav role="tablist" aria-label="Parts of the site" class="scrollbar-none flex h-10 shrink-0 items-stretch gap-1 overflow-x-auto overflow-y-hidden border-b px-5">
        <button v-for="t in TABS" :key="t.id" type="button" role="tab" :aria-selected="t.id === tab?.id" :data-testid="`site-tab-${t.id}`" class="whitespace-nowrap border-b-2 border-transparent px-3 text-[13.5px] font-medium text-muted-foreground hover:text-foreground aria-selected:border-live aria-selected:text-foreground" @click="go(t.id)">{{ t.id === "env" && site.framework === "wordpress" ? "wp-config" : t.name }}</button>
        <span class="flex-1" />
        <button type="button" class="flex shrink-0 items-center gap-1.5 px-2 text-[13px] text-muted-foreground hover:text-foreground" title="Its database, in Databases" data-testid="site-database" @click="site && openDatabaseOf(site)"><Database class="size-3.5" /><span class="hidden min-[1100px]:inline">Database</span></button>
      </nav>
      <component :is="tab?.view" :key="`${site.name}/${tab?.id}`" class="min-h-0 flex-1" :site="site" :url="url" :go-to="goTo" :ask="text('ask')" :terminal="text('terminal') !== null" @arrived="arrived" @edit="(path: string) => go('code', { path })" @terminal="go('code', { terminal: '1' })" @go="go" />
    </template>
    <EmptyState v-else-if="data || error" page title="This site is not here any more" :description="error?.message ?? 'It was removed, or its folder was moved.'"><Button variant="outline" @click="router.push('/sites')">All the sites</Button></EmptyState>
    <div v-else class="flex flex-1 items-center justify-center"><Spinner class="size-5 text-muted-foreground" /></div>
  </div>
</template>
