<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Download, RefreshCw } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useOperations } from "@/composables/useOperations";
import { useResource } from "@/composables/useResource";
import { useToast } from "@/composables/useToast";
import {
  checkToolUpdates,
  composerVersions,
  installToolStreamed,
  IpcError,
  listTools,
  pollJobToEnd,
} from "@/ipc/client";
import { statusText } from "@/lib/tooling";

/**
 * Composer: its version, updates, and the choice of a version to stay on. The
 * install is the same operation as the one on the Tooling page, so either page
 * shows it while it runs.
 */
defineProps<{ hasPhp: boolean }>();

const LATEST = "";
const OP_ID = "tool-install:composer";

const { t } = useI18n();
const toast = useToast();
const operations = useOperations();

const { data: tools, error, refresh: reload, mutate } = useResource("tools", listTools);
const { data: releases, error: releasesError } = useResource("composer-versions", composerVersions);

const composer = computed(() => tools.value?.find((tool) => tool.id === "composer") ?? null);
const operation = computed(() => operations.active.value.find((o) => o.id === OP_ID));
const installing = computed(() => operation.value !== undefined);

/** The version the user stays on, or LATEST while they follow new releases. */
const current = computed(() =>
  composer.value?.pinned && composer.value.version ? composer.value.version : LATEST,
);
const chosen = ref(LATEST);
watch(current, (v) => (chosen.value = v), { immediate: true });

const options = computed(() => {
  const versions = releases.value?.versions ?? [];
  const known = current.value && !versions.includes(current.value) ? [current.value, ...versions] : versions;
  const latest = releases.value?.latest;
  return [
    {
      value: LATEST,
      label: latest
        ? t("php.terminal.composer.latest", { version: latest })
        : t("php.terminal.composer.latestOnly"),
    },
    ...known.map((v) => ({ value: v, label: v })),
  ];
});

const status = computed(() => {
  const tool = composer.value;
  if (!tool?.installed) return "";
  if (tool.pinned) return t("php.terminal.composer.pinned");
  if (tool.update_available) return t("php.terminal.composer.updateTo", { version: tool.update_available });
  return t("php.terminal.composer.upToDate");
});

const checking = ref(false);

async function check(): Promise<void> {
  if (checking.value) return;
  checking.value = true;
  try {
    const fresh = await checkToolUpdates();
    mutate(() => fresh);
  } catch (e) {
    toast.error(t("php.terminal.composer.checkFailed"), (e as IpcError).message);
  } finally {
    checking.value = false;
  }
}

async function install(version: string): Promise<void> {
  if (installing.value) return;
  operations.begin({ id: OP_ID, kind: "tool-install", label: t("php.terminal.composer.installing") });
  try {
    const jobId = await installToolStreamed("composer", version || undefined);
    const final = await pollJobToEnd(
      jobId,
      (lines) => {
        const latest = lines.map(statusText).filter(Boolean).pop();
        if (latest) operations.update(OP_ID, { detail: latest });
      },
      undefined,
      500,
      5,
    );
    if (final.state !== "succeeded") throw new IpcError(final.error || `install ${final.state}`);
    await reload({ force: true });
    toast.success(t("php.terminal.composer.done", { version: composer.value?.version ?? version }));
  } catch (e) {
    toast.error(t("php.terminal.composer.failed"), e instanceof Error ? e.message : String(e));
    chosen.value = current.value;
  } finally {
    operations.end(OP_ID);
  }
}
</script>

<template>
  <section class="border bg-card p-4" data-testid="composer-card">
    <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
      <div class="min-w-0 flex-1">
        <h3 class="text-sm font-semibold">{{ $t("php.terminal.composer.title") }}</h3>
        <p v-if="composer?.installed" class="mt-1 text-xs text-muted-foreground" data-testid="composer-status">
          <span class="font-mono">{{ composer.version }}</span> · {{ status }}
        </p>
        <p v-else-if="composer?.external" class="mt-1 text-xs text-muted-foreground" data-testid="composer-status">
          {{ $t("php.terminal.composer.external", { path: composer.external_path ?? "" }) }}
        </p>
        <p v-else-if="composer" class="mt-1 text-xs text-muted-foreground" data-testid="composer-status">
          {{ $t("php.terminal.composer.missing") }}
        </p>
        <p v-else-if="error" class="mt-1 text-xs text-destructive">
          {{ $t("php.terminal.composer.loadFailed") }}: {{ error.message }}
        </p>
      </div>
      <Spinner v-if="!composer && !error" class="size-4" />
      <template v-if="composer?.installed">
        <Button variant="outline" size="sm" :disabled="checking || installing" data-testid="composer-check" @click="check">
          <Spinner v-if="checking" class="size-4" />
          <RefreshCw v-else />
          {{ $t("php.terminal.composer.check") }}
        </Button>
        <Button
          v-if="composer.update_available"
          size="sm"
          :disabled="installing"
          data-testid="composer-update"
          @click="install(LATEST)"
        >
          <Download />
          {{ $t("php.terminal.composer.update", { version: composer.update_available }) }}
        </Button>
      </template>
      <Button
        v-else-if="composer"
        size="sm"
        :disabled="installing || !hasPhp"
        data-testid="composer-install"
        @click="install(LATEST)"
      >
        <Download />
        {{ $t("php.terminal.composer.install") }}
      </Button>
    </div>

    <p v-if="composer && !hasPhp" class="mt-2 text-xs text-faint">{{ $t("php.terminal.composer.needsPhp") }}</p>

    <div v-if="composer?.installed" class="mt-3 flex flex-wrap items-center gap-2">
      <Select
        v-model="chosen"
        :options="options"
        :disabled="installing"
        :aria-label="$t('php.terminal.composer.versionLabel')"
        class="min-w-[170px]"
        data-testid="composer-version"
      />
      <Button
        v-if="chosen !== current"
        size="sm"
        :disabled="installing"
        data-testid="composer-use"
        @click="install(chosen)"
      >
        {{
          chosen === LATEST
            ? $t("php.terminal.composer.useLatest")
            : $t("php.terminal.composer.useVersion", { version: chosen })
        }}
      </Button>
    </div>
    <p v-if="installing" class="mt-2 flex items-center gap-2 text-xs text-muted-foreground" data-testid="composer-progress">
      <Spinner class="size-3.5" />
      <span class="truncate">{{ operation?.detail ?? $t("php.terminal.composer.installing") }}</span>
    </p>
    <p v-else-if="composer?.pinned" class="mt-2 text-xs text-faint">{{ $t("php.terminal.composer.pinnedNote") }}</p>
    <p v-if="composer?.installed && releasesError && !releases" class="mt-2 text-xs text-faint">
      {{ $t("php.terminal.composer.versionsFailed") }}: {{ releasesError.message }}
    </p>
    <p v-if="composer?.installed" class="mt-2 text-xs text-faint">{{ $t("php.terminal.composer.runsOn") }}</p>
  </section>
</template>
