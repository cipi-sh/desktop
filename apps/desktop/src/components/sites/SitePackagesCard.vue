<script setup lang="ts">
import { Plus, Trash2 } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

import PackageRow from "@/components/suite/PackageRow.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CARD, SECTION_LABEL } from "@/components/ui/styles";
import { usePackageJobs } from "@/composables/usePackageJobs";
import { listPackages } from "@/ipc/client";
import type { PackageInfo, SitePackage } from "@/ipc/types";
import { installedFirst } from "@/lib/suite";

/**
 * The packages of the Cipi suites in this site, and those it can take. A site
 * that takes none, such as a plain folder, shows no card. What the packages are
 * is read from the site's files, so it is read again after every change.
 */
const props = defineProps<{ site: { name: string }; url: string }>();

const { t } = useI18n();
const { revision, isRunning, change } = usePackageJobs();
const catalogue = ref<PackageInfo[]>([]);
const packages = ref<SitePackage[]>([]);
const error = ref<string | null>(null);
let asked = 0;

async function load(): Promise<void> {
  const id = ++asked;
  try {
    const answer = await listPackages(props.site.name);
    if (id !== asked) return;
    catalogue.value = answer.packages;
    packages.value = answer.sites[0]?.packages ?? [];
    error.value = null;
  } catch (e) {
    if (id === asked) error.value = e instanceof Error ? e.message : String(e);
  }
}
watch(
  () => props.site.name,
  () => {
    packages.value = [];
    void load();
  },
  { immediate: true },
);
watch(revision, () => void load());

const lists = computed(() => installedFirst(packages.value));
const infoOf = (id: string): PackageInfo | undefined => catalogue.value.find((p) => p.id === id);
const pairs = (of: SitePackage[]): { one: SitePackage; info: PackageInfo }[] =>
  of.flatMap((one) => {
    const info = infoOf(one.id);
    return info ? [{ one, info }] : [];
  });
const installed = computed(() => pairs(lists.value.installed));
const available = computed(() => pairs(lists.value.available));

const leaving = ref<PackageInfo | null>(null);
const asking = ref(false);
function askToRemove(info: PackageInfo): void {
  leaving.value = info;
  asking.value = true;
}
function remove(): void {
  if (leaving.value) void change(props.site.name, leaving.value, "remove");
}
const removeTitle = computed(() => (leaving.value ? t("suite.removeTitle", { package: leaving.value.title, site: props.site.name }) : ""));
</script>

<template>
  <section v-if="installed.length || available.length || error" data-testid="packages-card">
    <div class="mb-2 flex items-center justify-between gap-3 px-1">
      <h3 :class="SECTION_LABEL">{{ $t("suite.packages") }}</h3>
      <DropdownMenu v-if="available.length">
        <DropdownMenuTrigger as-child>
          <button type="button" class="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline disabled:opacity-50" :disabled="isRunning(site.name)" data-testid="package-add">
            <Plus class="size-3.5" aria-hidden="true" /> {{ $t("suite.add") }}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-[320px]">
          <DropdownMenuItem v-for="{ one, info } in available" :key="one.id" :disabled="one.blocked !== undefined" class="items-start" :data-testid="`package-add-${one.id}`" @select="change(site.name, info, 'install')">
            <span class="min-w-0">
              <span class="block text-[13px] font-semibold">{{ info.title }}</span>
              <span class="block text-[11.5px] leading-snug text-muted-foreground">{{ one.blocked ?? info.summary }}</span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <div :class="['divide-y overflow-hidden', CARD]">
      <p v-if="error" class="flex items-center justify-between gap-4 px-4 py-3 text-xs text-destructive" role="alert">
        <span class="min-w-0 truncate" :title="error">{{ error }}</span>
        <button type="button" class="shrink-0 font-medium text-brand hover:underline" @click="load">{{ $t("common.retry") }}</button>
      </p>
      <PackageRow v-for="{ one, info } in installed" :key="one.id" :site="site.name" :url="url" :info="info" :one="one" @remove="askToRemove(info)" />
      <p v-if="!installed.length && !error" class="px-4 py-3 text-xs text-faint">{{ $t("suite.none") }}</p>
    </div>
    <ConfirmDialog v-model:open="asking" tone="danger" :icon="Trash2" :title="removeTitle" :confirm-label="$t('common.remove')" @confirm="remove">
      {{ $t("suite.removeBody") }}
    </ConfirmDialog>
  </section>
</template>
