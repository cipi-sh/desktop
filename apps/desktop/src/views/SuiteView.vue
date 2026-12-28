<script setup lang="ts">
import { BookOpen, ExternalLink, PackagePlus, Plug, RefreshCw } from "lucide-vue-next";
import { computed, watch } from "vue";
import { useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { usePackageJobs } from "@/composables/usePackageJobs";
import { useResource } from "@/composables/useResource";
import { listPackages, openInBrowser } from "@/ipc/client";
import { sitesSelectIntent } from "@/lib/shortcuts/sitesIntent";
import { byPackage, SUITE_APPS } from "@/lib/suite";

/**
 * The Cipi suites in one page: which sites have which package, and the apps a
 * person puts on a server of theirs. A site's own packages are managed in its
 * inspector; from here a package goes into one more site.
 */
const router = useRouter();
const { data, loading, error, refresh } = useResource("packages", () => listPackages());
const { revision, isRunning, change } = usePackageJobs();
watch(revision, () => void refresh({ force: true }));

const rows = computed(() => (data.value ? byPackage(data.value.packages, data.value.sites) : []));
/** What it is for: the project, unless any PHP will do, and its oldest PHP. */
const KINDS: Record<string, string> = { laravel: "Laravel, ", symfony: "Symfony, ", wordpress: "WordPress, " };

function openSite(name: string): void {
  sitesSelectIntent.value = name;
  void router.push("/sites");
}
const connect = (key: string): void => void router.push({ path: "/servers/providers/add", query: { connect: key } });
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader :title="$t('nav.suite')" docs="/guide/suite">
      <template #actions>
        <Button variant="outline" size="sm" :disabled="loading" @click="refresh({ force: true })">
          <Spinner v-if="loading" class="size-4" />
          <RefreshCw v-else class="size-4" />
          {{ $t("common.refresh") }}
        </Button>
      </template>
    </PageHeader>

    <main class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-5xl space-y-9 px-6 py-6">
        <section aria-labelledby="suite-packages">
          <h3 id="suite-packages" class="font-display text-[15px] font-semibold">{{ $t("suite.packagesTitle") }}</h3>
          <p class="mb-3 mt-0.5 text-[13px] text-muted-foreground">{{ $t("suite.packagesHint") }}</p>

          <div v-if="!data && loading" class="flex justify-center border py-12"><Spinner class="size-6" /></div>
          <EmptyState v-else-if="!data" :icon="PackagePlus" :title="$t('suite.loadFailed')" :description="error?.message ?? ''" />
          <ul v-else class="divide-y border bg-card" data-testid="suite-packages">
            <li v-for="{ info, has, takes } in rows" :key="info.id" class="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3.5 sm:flex-nowrap" :data-testid="`suite-${info.id}`">
              <div class="min-w-0 flex-1 basis-full sm:basis-auto">
                <p class="flex flex-wrap items-baseline gap-x-2 text-[13.5px]">
                  <span class="font-semibold">{{ info.title }}</span>
                  <span class="text-[11.5px] text-faint">{{ KINDS[info.kind] ?? "" }}PHP {{ info.php }}+</span>
                </p>
                <p class="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{{ info.summary }}</p>
                <p v-if="has.length" class="mt-2 flex flex-wrap gap-1.5">
                  <button
                    v-for="one in has"
                    :key="one.site"
                    type="button"
                    class="inline-flex items-baseline gap-1.5 border bg-background px-2 py-0.5 text-[12px] transition-colors hover:border-foreground/30 hover:bg-muted"
                    :title="$t('suite.openSite', { site: one.site })"
                    @click="openSite(one.site)"
                  >
                    {{ one.site }} <span class="font-mono text-[11px] text-faint">{{ one.version }}</span>
                  </button>
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="sm" @click="openInBrowser(info.docs)"><BookOpen /> {{ $t("suite.docs") }}</Button>
                <DropdownMenu>
                  <DropdownMenuTrigger as-child>
                    <Button variant="outline" size="sm" :disabled="!takes.length" :title="takes.length ? undefined : $t('suite.noSite')"><PackagePlus /> {{ $t("suite.addTo") }}</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" class="max-h-[320px] min-w-[220px] overflow-y-auto">
                    <DropdownMenuItem v-for="one in takes" :key="one.site" :disabled="one.blocked !== undefined || isRunning(one.site)" class="items-start" @select="change(one.site, info, 'install')">
                      <span class="min-w-0">
                        <span class="block text-[13px]">{{ one.site }}</span>
                        <span v-if="one.blocked" class="block max-w-[260px] text-[11.5px] leading-snug text-muted-foreground">{{ one.blocked }}</span>
                      </span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          </ul>
        </section>

        <section aria-labelledby="suite-apps">
          <h3 id="suite-apps" class="font-display text-[15px] font-semibold">{{ $t("suite.appsTitle") }}</h3>
          <p class="mb-3 mt-0.5 text-[13px] text-muted-foreground">{{ $t("suite.appsHint") }}</p>
          <ul class="-mb-px -mr-px grid grid-cols-1 overflow-hidden border-l border-t sm:grid-cols-2 xl:grid-cols-3" data-testid="suite-apps">
            <li v-for="app in SUITE_APPS" :key="app.id" class="flex flex-col border-b border-r bg-card px-4 py-3.5" :data-testid="`suite-app-${app.id}`">
              <p class="text-[13.5px] font-semibold">{{ app.title }}</p>
              <p class="mt-0.5 flex-1 text-[12.5px] leading-snug text-muted-foreground">{{ $t(app.summaryKey) }}</p>
              <div class="-ml-2 mt-2.5 flex flex-wrap gap-1">
                <Button v-if="app.connector" variant="ghost" size="sm" @click="connect(app.connector)"><Plug /> {{ $t("suite.connect") }}</Button>
                <Button variant="ghost" size="sm" @click="openInBrowser(app.docs)"><ExternalLink /> {{ $t("suite.website") }}</Button>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </main>
  </div>
</template>
