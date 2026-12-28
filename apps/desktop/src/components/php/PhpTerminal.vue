<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { CircleCheck, RefreshCw } from "lucide-vue-next";

import CommandLine from "@/components/php/CommandLine.vue";
import ComposerCard from "@/components/php/ComposerCard.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useResource } from "@/composables/useResource";
import { useToast } from "@/composables/useToast";
import { installCliToPath, IpcError, terminalCommands } from "@/ipc/client";
import type { PhpVersion } from "@/ipc/types";
import { comparePhpVersions, isLegacyVersion } from "@/lib/phpVersion";
import { otherProgram, terminalPhp } from "@/lib/terminalPhp";

/**
 * What `php` and `composer` do in the user's terminal: whether they are Cipi's
 * (with a button that makes them so), the order in which a version is picked, and
 * Composer itself.
 */
const props = defineProps<{
  installed: PhpVersion[];
  defaultVersion: PhpVersion | null;
  settingDefault: boolean;
}>();

const emit = defineEmits<{ makeDefault: [version: PhpVersion] }>();

const { t } = useI18n();
const toast = useToast();

const { data: commands, loading, mutate } = useResource("terminal-commands", () => terminalCommands());
const php = computed(() => terminalPhp(commands.value));
const otherPhp = computed(() => otherProgram(commands.value, "php"));
const otherComposer = computed(() => otherProgram(commands.value, "composer"));

const busy = ref<"fix" | "check" | null>(null);

async function ask(): Promise<void> {
  const fresh = await terminalCommands(true);
  mutate(() => fresh);
}

async function check(): Promise<void> {
  if (busy.value) return;
  busy.value = "check";
  await ask().catch(() => mutate(() => []));
  busy.value = null;
}

async function fix(): Promise<void> {
  if (busy.value) return;
  busy.value = "fix";
  try {
    await installCliToPath(true);
    await ask();
    if (otherPhp.value) {
      toast.error(t("php.terminal.stillOther", { path: otherPhp.value }), t("php.terminal.stillOtherHint"));
    } else {
      toast.success(t("php.terminal.nowFirst"), t("php.terminal.openNew"));
    }
  } catch (e) {
    toast.error(t("php.terminal.fixFailed"), (e as IpcError).message);
  } finally {
    busy.value = null;
  }
}

/** Legacy versions can't be the default. */
const choices = computed(() =>
  props.installed.filter((v) => !isLegacyVersion(v)).map((v) => ({ value: v, label: `PHP ${v}` })),
);
/** The version the example commands name: the newest one worth switching to. */
const example = computed(() => {
  const others = props.installed.filter((v) => v !== props.defaultVersion);
  const supported = others.filter((v) => !isLegacyVersion(v));
  const [newest] = (supported.length ? supported : others).sort((a, b) => comparePhpVersions(b, a));
  return newest ?? props.defaultVersion ?? "8.4";
});
</script>

<template>
  <div class="flex flex-1 flex-col gap-4" data-testid="php-terminal">
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <h2 class="text-xl font-semibold tracking-[-0.2px]">{{ $t("php.terminal.title") }}</h2>
        <p class="mt-1 text-xs text-faint">{{ $t("php.terminal.subtitle") }}</p>
      </div>
      <Button variant="outline" size="sm" :disabled="busy !== null || loading" data-testid="terminal-check" @click="check">
        <Spinner v-if="busy === 'check'" class="size-4" />
        <RefreshCw v-else />
        {{ $t("php.terminal.checkAgain") }}
      </Button>
      <slot name="header-extra" />
    </div>

    <div data-testid="terminal-status" :data-state="loading ? 'loading' : php">
      <p v-if="loading" class="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner class="size-3.5" /> {{ $t("php.terminal.checking") }}
      </p>
      <p v-else-if="php === 'cipi' && !otherComposer" class="flex items-center gap-2 text-xs text-muted-foreground">
        <CircleCheck class="size-4 shrink-0 text-success" aria-hidden="true" />
        {{ $t("php.terminal.ok") }}
      </p>
      <InfoBanner v-else variant="warning">
        <template v-if="php === 'unknown'">
          <p>{{ $t("php.terminal.unknown") }}</p>
          <CommandLine class="mt-2" command="cipi-local path install --first" />
        </template>
        <template v-else>
          <p v-if="php === 'other'">{{ $t("php.terminal.other", { path: otherPhp ?? "" }) }}</p>
          <p v-else-if="php === 'missing'">{{ $t("php.terminal.missing") }}</p>
          <p v-if="otherComposer">
            {{
              php === "cipi"
                ? $t("php.terminal.composerOnlyOther", { path: otherComposer })
                : $t("php.terminal.composerOther", { path: otherComposer })
            }}
          </p>
          <Button size="sm" class="mt-2" :disabled="busy !== null" data-testid="terminal-fix" @click="fix">
            <Spinner v-if="busy === 'fix'" class="size-4" />
            {{ php === "missing" ? $t("php.terminal.add") : $t("php.terminal.use") }}
          </Button>
        </template>
      </InfoBanner>
    </div>

    <section class="border bg-card p-4" data-testid="php-order">
      <h3 class="text-sm font-semibold">{{ $t("php.terminal.order.title") }}</h3>
      <p class="mt-1 text-xs leading-relaxed text-faint">{{ $t("php.terminal.order.subtitle") }}</p>
      <ol class="mt-3.5 space-y-4">
        <li v-for="step in ['session', 'site', 'default']" :key="step" class="flex items-start gap-2.5">
          <span
            class="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-medium text-muted-foreground"
            aria-hidden="true"
          >
            {{ step === "session" ? 1 : step === "site" ? 2 : 3 }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-[13px] font-semibold leading-tight">{{ $t(`php.terminal.order.${step}`) }}</span>
            <span class="mb-2 mt-0.5 block text-xs text-faint">{{ $t(`php.terminal.order.${step}Note`) }}</span>
            <CommandLine v-if="step === 'session'" :command="`cipi-local use ${example} --terminal`" />
            <CommandLine v-else-if="step === 'site'" :command="`cipi-local use . ${example}`" />
            <Select
              v-else-if="defaultVersion && choices.length"
              :model-value="defaultVersion"
              :options="choices"
              :disabled="settingDefault"
              :aria-label="$t('php.terminal.order.defaultLabel')"
              class="min-w-[130px]"
              data-testid="default-php"
              @update:model-value="(v) => emit('makeDefault', v)"
            />
          </span>
        </li>
      </ol>
      <div class="mt-4 space-y-2 border-t pt-3 text-xs text-faint">
        <p>{{ $t("php.terminal.order.which") }}</p>
        <CommandLine command="cipi-local use" />
        <p v-if="installed.length">{{ $t("php.terminal.order.named", { version: example }) }}</p>
      </div>
    </section>

    <ComposerCard :has-php="installed.length > 0" />
  </div>
</template>
