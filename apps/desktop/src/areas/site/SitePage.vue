<script setup lang="ts">
import { ExternalLink } from "lucide-vue-next";
import { computed, defineAsyncComponent, watch, type Component } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useDaemon } from "@/composables/useDaemon";
import { usePoll } from "@/composables/usePoll";
import { useResource } from "@/composables/useResource";
import { useTld } from "@/composables/useTld";
import { openInBrowser, sitesAndParked } from "@/ipc/client";
import { siteHost, siteUrl } from "@/lib/siteUrl";
import { toastOnError } from "@/lib/toastActions";

import SiteTrail from "./SiteTrail.vue";

/** Everything about one site, without leaving the app. */
const TABS: { id: string; name: string; view: Component }[] = [
  { id: "setup", name: "Set up", view: defineAsyncComponent(() => import("./setup/SetupView.vue")) },
  { id: "brief", name: "Brief", view: defineAsyncComponent(() => import("@/areas/brief/views/SiteView.vue")) },
  { id: "tasks", name: "Tasks", view: defineAsyncComponent(() => import("@/areas/tasks/views/SiteView.vue")) },
  { id: "docs", name: "Docs", view: defineAsyncComponent(() => import("@/areas/docs/views/SiteView.vue")) },
  { id: "code", name: "Code", view: defineAsyncComponent(() => import("./code/CodeView.vue")) },
  { id: "database", name: "Database", view: defineAsyncComponent(() => import("./database/DatabaseView.vue")) },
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

const openSite = (): void => void toastOnError("Couldn't open the site", () => openInBrowser(url.value));
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader :title="site ? siteHost(site, tld) : name">
      <template #title>
        <SiteTrail :name="name" :title="site ? siteHost(site, tld) : name" :sites="sites" @site="(to) => router.push({ name: 'site', params: { name: to, tab: tab?.id } })" />
      </template>
      <template #actions>
        <Button v-if="site" size="sm" @click="openSite"><ExternalLink />Open</Button>
      </template>
    </PageHeader>
    <template v-if="site">
      <nav role="tablist" aria-label="Parts of the site" class="scrollbar-none flex h-10 shrink-0 items-stretch gap-1 overflow-x-auto overflow-y-hidden border-b px-3">
        <button v-for="t in TABS" :key="t.id" type="button" role="tab" :aria-selected="t.id === tab?.id" :data-testid="`site-tab-${t.id}`" class="whitespace-nowrap border-b-2 border-transparent px-3 text-[13.5px] font-medium text-muted-foreground hover:text-foreground aria-selected:border-live aria-selected:text-foreground" @click="go(t.id)">{{ t.id === "env" && site.framework === "wordpress" ? "wp-config" : t.name }}</button>
      </nav>
      <component :is="tab?.view" :key="`${site.name}/${tab?.id}`" class="min-h-0 flex-1" :site="site" :url="url" :go-to="goTo" :ask="text('ask')" :terminal="text('terminal') !== null" @arrived="arrived" @edit="(path: string) => go('code', { path })" @terminal="go('code', { terminal: '1' })" @go="go" />
    </template>
    <EmptyState v-else-if="data || error" page title="This site is not here any more" :description="error?.message ?? 'It was removed, or its folder was moved.'"><Button variant="outline" @click="router.push('/sites')">All the sites</Button></EmptyState>
    <div v-else class="flex flex-1 items-center justify-center"><Spinner class="size-5 text-muted-foreground" /></div>
  </div>
</template>
