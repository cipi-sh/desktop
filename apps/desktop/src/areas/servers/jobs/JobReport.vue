<script setup lang="ts">
import { computed } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";

import type { Server } from "../api";
import CopyText from "../ui/CopyText.vue";
import DetailRow from "../ui/DetailRow.vue";
import Details from "../ui/Details.vue";
import Secret from "../ui/Secret.vue";
import KeepCredentials from "./KeepCredentials.vue";
import type { JobOutcome } from "./outcome";

/** What a job left when it ended, above its output: the error and what to
 *  check, secrets shown once, where a dump went, how `cipi.yml` applied. */
const props = defineProps<{ outcome: JobOutcome; result: Record<string, unknown> | null; server: Server | null }>();
defineEmits<{ leave: [] }>();

const yml = computed(() => props.outcome.yml);
const ymlSays = computed(() => {
  const y = yml.value;
  if (!y) return null;
  const changes = `${y.applied} ${y.applied === 1 ? "change" : "changes"}`;
  switch (y.outcome) {
    case "applied":
      return { bad: false, title: `cipi.yml applied: ${changes}.`, list: y.errors };
    case "unchanged":
      return { bad: false, title: "Nothing to apply: the server already matches cipi.yml.", list: y.errors };
    case "partial":
      return { bad: true, title: `${changes} applied, ${y.failed} failed. Fix what failed and apply again: only what still differs is changed.`, list: [...y.failures, ...y.errors] };
    case "blocked":
      return { bad: true, title: "Nothing was applied. Resolve these first.", list: [...y.blockers, ...y.errors] };
    case "invalid":
      return { bad: true, title: "cipi.yml is not valid, so nothing was applied.", list: y.errors };
    default:
      return { bad: true, title: "There is no cipi.yml in the current release. Commit one and deploy.", list: y.errors };
  }
});
</script>

<template>
  <div class="space-y-3 empty:hidden">
    <InfoBanner v-if="outcome.error && !yml" :variant="outcome.published ? 'warning' : 'destructive'">{{ outcome.error }}</InfoBanner>
    <InfoBanner v-if="outcome.hints.length">
      <p class="font-medium text-foreground">What to check</p>
      <ul class="mt-1 list-disc space-y-1 pl-4"><li v-for="hint in outcome.hints" :key="hint">{{ hint }}</li></ul>
    </InfoBanner>

    <InfoBanner v-if="ymlSays" :variant="ymlSays.bad ? 'warning' : 'info'">
      <p>{{ ymlSays.title }}</p>
      <ul v-if="ymlSays.list.length" class="mt-1 list-disc space-y-1 pl-4"><li v-for="line in ymlSays.list" :key="line">{{ line }}</li></ul>
    </InfoBanner>

    <template v-if="outcome.repository">
      <InfoBanner v-if="outcome.repository.status === 'ok'">
        The deploy key reads the repository<template v-if="outcome.repository.branch">, on branch <code class="font-mono">{{ outcome.repository.branch }}</code></template>.
      </InfoBanner>
      <InfoBanner v-else variant="warning">
        <p v-if="outcome.repository.status === 'nobranch'">
          The repository has no branch <code class="font-mono">{{ outcome.repository.branch ?? "with that name" }}</code>. Deploys fail until the app points at one that exists.
        </p>
        <p v-else>The deploy key cannot read the repository, so the first deploy will fail. Add the key to the repository, then deploy.</p>
        <p v-if="outcome.repository.error" class="mt-1 font-mono">{{ outcome.repository.error }}</p>
        <CopyText v-if="outcome.repository.hint" :value="outcome.repository.hint" class="mt-1" />
      </InfoBanner>
    </template>

    <p v-if="outcome.build" class="text-[13px] text-muted-foreground">
      Every deploy runs <code class="font-mono text-foreground">{{ outcome.build }}</code> before the release goes live.
    </p>

    <div v-if="outcome.engineGone" class="border bg-background px-4 py-2">
      <p class="py-1.5 text-[13px] font-medium">
        <template v-if="outcome.engineGone.to">{{ outcome.engineGone.to }} runs in place of {{ outcome.engineGone.label }}.</template>
        <template v-else>{{ outcome.engineGone.label }} was removed from this server.</template>
      </p>
      <Details v-if="!outcome.engineGone.to">
        <DetailRow label="Last dumps" :value="outcome.engineGone.dumps" copy />
        <DetailRow label="Data directory" :value="outcome.engineGone.dataKept" copy />
        <DetailRow label="Default engine now" :value="outcome.engineGone.defaultEngine ?? 'None: there is no database server here'" />
        <DetailRow v-if="outcome.engineGone.appsLocal.length" label="Apps to repoint" :value="outcome.engineGone.appsLocal.join(', ')" />
      </Details>
    </div>

    <div v-if="outcome.secrets.length">
      <p class="mb-2 text-[13px] font-medium text-warning">Shown once: save these now</p>
      <div class="border bg-background"><Secret v-for="secret in outcome.secrets" :key="secret.label" v-bind="secret" /></div>
      <KeepCredentials v-if="server" :server="server" :result="result" @leave="$emit('leave')" />
    </div>
    <div v-if="outcome.backupFile">
      <p class="mb-2 text-[13px] font-medium">The dump is on the server</p>
      <CopyText :value="outcome.backupFile" block />
    </div>
  </div>
</template>
