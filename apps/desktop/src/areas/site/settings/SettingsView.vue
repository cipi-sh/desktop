<script setup lang="ts">
import { Globe, ListVideo, Plug, SlidersHorizontal, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import ServersPanel from "@/areas/mcp/ServersPanel.vue";
import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import SiteDomainsCard from "@/components/sites/SiteDomainsCard.vue";
import SiteEnvironmentCard from "@/components/sites/SiteEnvironmentCard.vue";
import SiteHeadersCard from "@/components/sites/SiteHeadersCard.vue";
import SiteLaravelAppCard from "@/components/sites/SiteLaravelAppCard.vue";
import SiteProcessesCard from "@/components/sites/SiteProcessesCard.vue";
import WebRootDialog from "@/components/sites/WebRootDialog.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import Switch from "@/components/ui/Switch.vue";
import { useDaemon } from "@/composables/useDaemon";
import { usePlatform } from "@/composables/usePlatform";
import { useResource } from "@/composables/useResource";
import { useSiteEdits } from "@/composables/useSiteEdits";
import { useTld } from "@/composables/useTld";
import { sitesAndParked } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";
import { isAppSite, parentDir, tildify } from "@/lib/sites";

/** How a site is served, and what its assistants can use: one part at a time. */
const props = defineProps<{ site: SiteEntry; url: string }>();
const emit = defineEmits<{ edit: [path: string] }>();

const PARTS = [
  { id: "site", label: "PHP and folder", icon: SlidersHorizontal },
  { id: "domains", label: "Domains", icon: Globe },
  { id: "processes", label: "Processes", icon: ListVideo },
  { id: "mcp", label: "MCP servers", icon: Plug },
] as const;

const route = useRoute();
const router = useRouter();
const part = computed(() => PARTS.find((p) => p.id === route.query.part)?.id ?? "site");
const show = (id: string): void => void router.replace({ path: route.path, query: { part: id } });

const { report } = useDaemon();
const { home } = usePlatform();
const tld = useTld();
const { data, refresh } = useResource("sites", sitesAndParked);
const reload = (): Promise<void> => refresh({ force: true });
const { busy, toggleSecure, changeSitePhp, clearSitePhp, changeSiteWebRoot, toggleFrontController, changeWpAutoLogin, removeSite } = useSiteEdits(reload);
const working = computed(() => busy.value !== null);

const phpVersions = computed(() => (report.value?.php ?? []).map((p) => p.version));
const parked = computed(() => {
  const dir = parentDir(props.site.document_root);
  return props.site.kind === "parked" && data.value?.parked.includes(dir) ? dir : null;
});
const routes = computed(() => !props.site.is_wordpress && !isAppSite(props.site) && props.site.uses_front_controller !== undefined);
const choosingRoot = ref(false);
const removing = ref(false);
async function remove(): Promise<void> {
  if (await removeSite(props.site)) void router.push("/sites");
}

const INTRO = "max-w-[62ch] text-[13.5px] leading-relaxed text-muted-foreground";
const processes = ref<InstanceType<typeof SiteProcessesCard> | null>(null);
const app = ref<InstanceType<typeof SiteLaravelAppCard> | null>(null);
</script>

<template>
  <div class="flex h-full min-h-0">
    <nav class="w-[196px] shrink-0 border-r bg-sidebar py-3 max-[900px]:w-[168px]" aria-label="Settings of the site">
      <button v-for="p in PARTS" :key="p.id" type="button" class="flex h-[34px] w-full items-center gap-2.5 border-l-[3px] border-transparent pl-[17px] pr-3 text-left text-[13.5px] text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-offset-[-2px] aria-[current=page]:border-live aria-[current=page]:bg-selected aria-[current=page]:font-semibold aria-[current=page]:text-foreground" :aria-current="p.id === part ? 'page' : undefined" :data-testid="`site-settings-${p.id}`" @click="show(p.id)">
        <component :is="p.icon" class="size-4 shrink-0" />{{ p.label }}
      </button>
    </nav>
    <div class="scrollbar-slim min-h-0 min-w-0 flex-1 overflow-y-auto px-7 pb-10 pt-6">
      <div class="max-w-[820px] space-y-7">
        <template v-if="part === 'site'">
          <SiteEnvironmentCard :site="site" :report="report" :php-versions="phpVersions" :default-php="report?.default_php ?? ''" :home="home" :parent-dir="parked" :busy="working" @change-php="changeSitePhp" @clear-php="clearSitePhp" @toggle-secure="toggleSecure" @change-wp-auto-login="changeWpAutoLogin" @node-changed="reload" />
          <SettingsGroup label="Folder">
            <SettingRow label="Web root">
              <template #description>{{ site.web_subpath ? "The folder that is served, inside the one of the site" : "Found by itself" }}</template>
              <template #control><code class="max-w-[260px] truncate font-mono text-[12.5px] text-muted-foreground">{{ site.web_subpath || "automatic" }}</code><Button size="sm" variant="outline" :disabled="working" @click="choosingRoot = true">Change</Button></template>
            </SettingRow>
            <SettingRow v-if="routes" :label="$t('sites.actions.frontController')">
              <template #description><i18n-t scope="global" keypath="sites.actions.frontControllerHint" tag="span"><template #index><code class="font-mono">index.php</code></template><template #php><code class="font-mono">.php</code></template></i18n-t></template>
              <template #control><Switch :model-value="site.uses_front_controller ?? false" :disabled="working" :aria-label="$t('sites.actions.frontController')" @update:model-value="toggleFrontController(site, $event)" /></template>
            </SettingRow>
            <SettingRow v-if="site.kind === 'linked'" label="Remove from Cipi">
              <template #description>It stops being served. Its folder and its database stay.</template>
              <template #control><Button size="sm" variant="outline" class="text-destructive" :disabled="working" data-testid="site-remove" @click="removing = true"><Trash2 />Remove</Button></template>
            </SettingRow>
            <SettingRow v-else-if="parked" label="Remove from Cipi">
              <template #description>It is served because {{ tildify(parked, home) }} is parked. Move its folder out of there, or stop serving that folder from the list of sites.</template>
              <template #control><Button size="sm" variant="outline" @click="router.push('/sites')">All the sites</Button></template>
            </SettingRow>
          </SettingsGroup>
        </template>
        <template v-else-if="part === 'domains'">
          <p :class="INTRO">The names this site answers to on this computer, and what its answers carry. The names online are in Online.</p>
          <SiteDomainsCard :site="site" :tld="tld" @domains-changed="reload" />
          <SiteHeadersCard :site="site" />
        </template>
        <template v-else-if="part === 'processes'">
          <p :class="INTRO">What the site needs running while you work on it, like Vite, a queue or Reverb. Cipi starts them with the first request and stops them when nobody uses the site.</p>
          <SiteLaravelAppCard v-if="site.framework === 'laravel_rust' || site.framework === 'laravel_go'" ref="app" :site="site" :framework="site.framework" @processes-changed="processes?.refresh()" />
          <SiteProcessesCard ref="processes" :site="site" @processes-changed="app?.refresh()" />
        </template>
        <ServersPanel v-else :site="site.name" :framework="site.framework" @file="emit('edit', $event)" @all="router.push('/general/mcp')">
          <template #intro>What the assistants can use when they work on {{ site.name }}, besides its files. Add what only this project needs, and turn off what it does not.</template>
        </ServersPanel>
      </div>
    </div>
    <WebRootDialog v-model:open="choosingRoot" :site="site" :busy="working" @change-web-root="changeSiteWebRoot" />
    <ConfirmDialog v-model:open="removing" :title="`Remove ${site.name}?`" confirm-label="Remove" tone="danger" :icon="Trash2" @confirm="remove">Cipi stops serving it. Its folder, its files and its database stay where they are.</ConfirmDialog>
  </div>
</template>
