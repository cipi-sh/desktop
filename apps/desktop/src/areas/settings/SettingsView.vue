<script setup lang="ts">
import { CircleAlert, TriangleAlert } from "lucide-vue-next";
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";

import DaemonDownHero from "@/components/DaemonDownHero.vue";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import { useDaemon } from "@/composables/useDaemon";
import { loadPlatform } from "@/composables/usePlatform";
import { openLoginItems } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { sectionOf, SECTIONS, type Section, type SectionId } from "./sections";
import GeneralSection from "./sections/GeneralSection.vue";
import { useNotices } from "./useNotices";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { connected } = useDaemon();
const { loadAutostart, on } = useNotices();

const PAGES = {
  app: GeneralSection,
  startup: defineAsyncComponent(() => import("./sections/StartupSection.vue")),
  code: defineAsyncComponent(() => import("./sections/CodeSection.vue")),
  browsers: defineAsyncComponent(() => import("./sections/BrowsersSection.vue")),
  assistants: defineAsyncComponent(() => import("./sections/AccountsSection.vue")),
  "local-models": defineAsyncComponent(() => import("./sections/LocalModelsSection.vue")),
  mcp: defineAsyncComponent(() => import("./sections/ServersSection.vue")),
  network: defineAsyncComponent(() => import("./sections/NetworkSection.vue")),
  sites: defineAsyncComponent(() => import("./sections/SitesSection.vue")),
  proxy: defineAsyncComponent(() => import("./sections/ProxySection.vue")),
  about: defineAsyncComponent(() => import("./sections/AboutPage.vue")),
} satisfies Record<SectionId, unknown>;

const section = computed<Section>(() => sectionOf(route.params.section) ?? (SECTIONS[0] as Section));
const page = ref<HTMLElement | null>(null);

/** Goes to the setting that was looked for, and marks it for a moment. */
async function point(): Promise<void> {
  const id = typeof route.query.at === "string" ? route.query.at : "";
  if (!/^[a-z-]+$/.test(id)) return;
  // The page can still be on its way.
  for (let i = 0; i < 20; i++) {
    await nextTick();
    const row = page.value?.querySelector<HTMLElement>(`[data-setting="${id}"]`);
    if (row) {
      row.scrollIntoView({ block: "center" });
      row.classList.remove("setting-found");
      void row.offsetWidth;
      row.classList.add("setting-found");
      row.querySelector<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled])")?.focus({ preventScroll: true });
      // Coming back later is not looking for it again.
      void router.replace({ path: route.path });
      return;
    }
    await new Promise((done) => setTimeout(done, 50));
  }
}
watch(() => route.fullPath, () => void point());
watch(section, () => page.value?.scrollTo?.({ top: 0 }));
onMounted(() => {
  void loadPlatform();
  void loadAutostart();
  void point();
});
const openApproval = (): Promise<boolean> => toastOnError(t("settings.general.errors.loginItems"), () => openLoginItems());
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader :title="section.label" />
    <div ref="page" class="min-h-0 flex-1 overflow-y-auto px-6 pb-10 pt-6 min-[1180px]:px-8" :data-section="section.id">
      <div class="max-w-[880px] space-y-5">
        <div
          v-for="b in on(section.id)"
          :key="b.id"
          class="flex gap-3 border p-4"
          :class="b.tone === 'warning' ? 'border-warning/40 bg-warning/10' : 'border-destructive/40 bg-destructive/10'"
          :data-testid="`banner-${b.id}`"
        >
          <TriangleAlert v-if="b.tone === 'warning'" class="mt-0.5 size-4 shrink-0 text-warning" />
          <CircleAlert v-else class="mt-0.5 size-4 shrink-0 text-destructive" />
          <div class="min-w-0">
            <p class="text-[13.5px] font-semibold">{{ b.title }}</p>
            <p class="mt-0.5 text-[12.5px] text-muted-foreground">{{ b.body }}</p>
            <Button v-if="b.loginItems" variant="outline" size="sm" class="mt-3" @click="openApproval">{{ $t("settings.general.openLoginItems") }}</Button>
          </div>
        </div>
        <DaemonDownHero v-if="section.local && connected === false" />
        <component :is="PAGES[section.id]" v-else />
      </div>
    </div>
  </div>
</template>

<style scoped>
:deep(.setting-found) {
  animation: setting-found 2.2s ease-out;
}
@keyframes setting-found {
  0%, 45% { background-color: hsl(var(--selected)); box-shadow: 0 0 0 2px hsl(var(--live)); }
}
@media (prefers-reduced-motion: reduce) {
  :deep(.setting-found) { animation-timing-function: step-end; }
}
</style>
