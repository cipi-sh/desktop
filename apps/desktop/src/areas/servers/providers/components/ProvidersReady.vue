<script setup lang="ts">
import { CloudCog, Download, PackageX, Unplug } from "lucide-vue-next";
import { computed, onMounted, watch } from "vue";
import { RouterLink } from "vue-router";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { count } from "../../lib/format";
import { usePhp } from "../lib/usePhp";
import { useProviders } from "../store";

/**
 * What a page of the providers needs before it can show anything: the
 * connectors in this build, and a PHP that runs them. The slot is the page.
 */
const { state, catalog, problem, accounts, load } = useProviders();
const php = usePhp();
const needsPhp = computed(() => state.value?.bundled === true && state.value.php === null);
const kept = computed(() => (accounts.value.length ? ` Your ${count(accounts.value.length, "account")} stay as they are.` : ""));

onMounted(load);
watch(
  needsPhp,
  (needed) => {
    if (needed && !php.version.value) void php.look();
  },
  { immediate: true },
);

async function install(): Promise<void> {
  if (await php.install()) await load();
}
</script>

<template>
  <slot v-if="catalog" />
  <EmptyState
    v-else-if="state && !state.bundled"
    page
    :icon="PackageX"
    title="This build has no connectors"
    :description="`Providers work through a package that is added when Cipi is released, and this copy was built without it. The app from cipi.sh has it.${kept}`"
  />
  <EmptyState
    v-else-if="needsPhp"
    page
    :icon="CloudCog"
    title="Providers need PHP 8.3 or newer"
    :description="`The connectors are written in PHP and run on the one of your local environment. It is not there yet.${kept}`"
  >
    <div class="flex flex-col items-center gap-3">
      <div class="flex flex-wrap justify-center gap-2">
        <Button v-if="php.version.value" :disabled="php.installing.value" @click="install">
          <Spinner v-if="php.installing.value" class="size-4" /><Download v-else />
          {{ php.installing.value ? `Installing PHP ${php.version.value}` : `Install PHP ${php.version.value}` }}
        </Button>
        <Button v-else-if="php.problem.value" variant="outline" @click="php.look()">Look again</Button>
        <Spinner v-else class="size-5" />
        <RouterLink v-if="!php.installing.value" v-slot="{ navigate }" to="/php" custom><Button variant="outline" @click="navigate">Open PHP in Local</Button></RouterLink>
      </div>
      <p v-if="php.installing.value" class="h-4 max-w-md truncate font-mono text-xs text-muted-foreground" role="status">{{ php.line.value || "Starting" }}</p>
      <p v-else-if="php.problem.value" class="max-w-md text-xs leading-relaxed text-destructive" role="alert">{{ php.problem.value }}</p>
    </div>
  </EmptyState>
  <EmptyState v-else-if="problem" page :icon="Unplug" title="The connectors do not answer" :description="problem.message">
    <Button variant="outline" @click="load()">Try again</Button>
  </EmptyState>
  <div v-else class="grid flex-1 place-items-center" aria-busy="true"><Spinner class="size-5" /></div>
</template>
