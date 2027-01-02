<script setup lang="ts">
import { computed, type UnwrapNestedRefs } from "vue";
import { useI18n } from "vue-i18n";

import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";
import { SYMFONY_DATABASE_LABELS, SYMFONY_LTS, type SymfonyStarter } from "@/composables/useSymfonyStarter";
import type { SymfonyDatabase, SymfonyKind } from "@/ipc/types";

/**
 * Step 2 of New site for Symfony: what it is going to be, its version, its
 * database and Git, with the commands the job runs below.
 */
const props = defineProps<{ starter: UnwrapNestedRefs<SymfonyStarter> }>();
const { t } = useI18n();

const KINDS: SymfonyKind[] = ["web", "api", "minimal"];
const kinds = computed(() => KINDS.map((k) => ({ value: k, label: t(`siteCreate.symfony.${k}`) })));
const versions = computed(() => [
  { value: "", label: t("siteCreate.symfony.newest") },
  { value: SYMFONY_LTS.version, label: t("siteCreate.symfony.lts", { version: SYMFONY_LTS.version }) },
]);
const databases = computed(() => [
  ...(Object.keys(SYMFONY_DATABASE_LABELS) as SymfonyDatabase[]).map((d) => ({ value: d as string, label: SYMFONY_DATABASE_LABELS[d] })),
  { value: "later", label: t("siteCreate.laravel.jsLater") },
]);
const databaseNote = computed(() => {
  const { database } = props.starter.form;
  if (database === "later") return t("siteCreate.symfony.dbLater");
  return database === "sqlite" ? t("siteCreate.app.dbFileNote") : t("siteCreate.app.dbServiceNote", { db: SYMFONY_DATABASE_LABELS[database] });
});
const ROW = "flex min-h-[52px] items-center justify-between gap-4 px-3.5 py-2";
</script>

<template>
  <div>
    <div class="divide-y border bg-background">
      <div :class="ROW">
        <div class="min-w-0">
          <p class="text-[13px] font-semibold">{{ $t("siteCreate.symfony.kind") }}</p>
          <p class="text-[11px] text-faint" data-testid="ns-sf-kind">{{ $t(`siteCreate.symfony.${starter.form.kind}Hint`) }}</p>
        </div>
        <SegmentedControl :model-value="starter.form.kind" :options="kinds" variant="plain" :aria-label="$t('siteCreate.symfony.kind')" @update:model-value="starter.form.kind = $event as SymfonyKind" />
      </div>
      <div v-if="starter.choosesVersion" :class="ROW">
        <p class="text-[13px] font-semibold">{{ $t("siteCreate.symfony.version") }}</p>
        <Select v-model="starter.form.version" :options="versions" class="w-56 shrink-0" :aria-label="$t('siteCreate.symfony.version')" />
      </div>
      <div v-if="starter.hasDatabase" :class="ROW">
        <div class="min-w-0">
          <p class="text-[13px] font-semibold">{{ $t("siteCreate.laravel.database") }}</p>
          <p class="text-[11px] text-faint" data-testid="ns-sf-db">{{ databaseNote }}</p>
        </div>
        <Select :model-value="starter.form.database" :options="databases" class="w-40 shrink-0" :aria-label="$t('siteCreate.laravel.database')" @update:model-value="starter.form.database = $event as SymfonyDatabase" />
      </div>
      <div :class="ROW">
        <div class="min-w-0">
          <p class="text-[13px] font-semibold">{{ $t("siteCreate.laravel.initGit") }}</p>
          <p class="text-[11px] text-faint">{{ $t("siteCreate.symfony.gitHint") }}</p>
        </div>
        <Switch v-model="starter.form.git" :aria-label="$t('siteCreate.laravel.initGit')" />
      </div>
    </div>

    <div class="mt-4 border bg-background px-3.5 py-3" data-testid="ns-command">
      <p class="text-[10px] font-semibold uppercase tracking-[0.6px] text-faint">{{ $t("siteCreate.laravel.whatCipiWillDo") }}</p>
      <p v-for="(cmd, i) in starter.commands" :key="cmd" :class="['break-words font-mono text-[12.5px]', i === 0 ? 'mt-1.5' : 'mt-1']">{{ cmd }}</p>
      <p class="mt-1.5 text-xs text-muted-foreground">{{ $t("siteCreate.symfony.note") }}</p>
    </div>
  </div>
</template>
