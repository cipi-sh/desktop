<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError, type ServerError } from "../../../api";
import { str } from "../../../lib/format";
import { confirm } from "../../../ui/confirm";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useServerData, type FormErrors } from "../../../useServer";
import { useApp } from "../useApp";
import { useDeploy } from "./data";
import type { DeployKey } from "./key";

/** The key the server reads the repository with, and where it is. */
const props = defineProps<{ from: ReturnType<typeof useServerData<DeployKey>> }>();
const { app, name, path } = useApp();
const { run, isBusy } = useActions();
const { active } = useDeploy(name);
const key = computed(() => props.from.data.value);
const old = computed(() => {
  const error = props.from.error.value ? toServerError(props.from.error.value) : null;
  return error !== null && (error.unsupported || error.status === 503);
});
const forge = computed(() => str(key.value?.provider_label) || str(key.value?.provider) || "the Git provider");
const automatic = computed(() => key.value?.token === true && !!key.value.provider);
/** Cipi asked the provider first, and it said no: nothing changed. */
const refused = ref<string | null>(null);
const problem = ref<string | null>(null);
const changed = ref<DeployKey | null>(null);
const errors: FormErrors = {
  message: problem,
  fields: ref({}),
  set: (error: ServerError) => {
    if ("forge_refused" in error.errors) refused.value = error.message.replace(/^.{0,40}? did not take the new key:\s*/, "");
    else problem.value = error.message;
  },
  clear: () => (refused.value = problem.value = null),
};

async function make(manual = false): Promise<void> {
  const body =
    key.value?.needed === false ? "The app reads its repository without a key, so deploys go on as they are."
    : automatic.value && !manual ? `Cipi adds it to the repository at ${forge.value} first, then takes the old one off. If ${forge.value} refuses, nothing changes.`
    : `Deploys of ${name} fail until you add the new key to the repository yourself.`;
  const danger = key.value?.needed !== false && (manual || !automatic.value);
  if (!(await confirm({ title: `Make a new deploy key for ${name}?`, body, action: "Make a new key", calm: !danger }))) return;
  await run("deploy-key", (api) => api.post(path("deploy-key", "regenerate"), { manual }, { timeout: 90 }), {
    label: "New deploy key",
    done: "New deploy key made",
    form: errors,
    after: (reply) => {
      changed.value = { ...(reply.data as DeployKey) };
      if (changed.value.public_key) props.from.mutate((now) => ({ ...now, ...changed.value }));
      else void props.from.refresh({ force: true });
    },
  });
}
</script>

<template>
  <Section v-if="!old" title="Deploy key" :description="key?.needed === false ? undefined : 'The server reads the repository with it. This is the public half; the private one never leaves the server.'">
    <template v-if="key && key.needed !== false" #actions><Status :tone="key.registered ? 'ok' : 'idle'">{{ key.registered ? `At ${forge}` : "Added by hand" }}</Status></template>
    <Remote v-slot="{ data: found }" :from="from" what="The deploy key" height="8rem" bare>
      <div class="space-y-4">
        <p v-if="found.needed === false" class="text-[13px] text-muted-foreground">{{ found.public_repository ? "The repository is public, so the app reads it without a key." : "The app has no repository to read with it." }}</p>
        <InfoBanner v-if="refused" variant="destructive">
          <p class="font-medium">{{ forge }} did not take the new key, so nothing changed</p>
          <p>{{ refused }}</p>
          <div class="mt-2 flex gap-2"><Button variant="outline" size="sm" :disabled="isBusy('deploy-key')" @click="make(true)">Make it anyway, I add it by hand</Button><Button variant="ghost" size="sm" @click="refused = null">Keep the key</Button></div>
        </InfoBanner>
        <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>
        <InfoBanner v-if="changed && !changed.registered && found.needed !== false" variant="warning">Deploys fail until this key is on the repository, read only.<template v-if="changed.previous_fingerprint"> Then remove the old one there: <code class="font-mono">{{ changed.previous_fingerprint }}</code></template></InfoBanner>
        <template v-else-if="changed && found.needed !== false">
          <InfoBanner v-if="changed.repository_access === 'denied' || changed.repository_access === 'nobranch'" variant="warning">{{ changed.repository_access === "denied" ? "The server cannot read the repository with the new key yet." : `The server reads the repository, but finds no branch ${found.branch ?? app.branch ?? ""}.` }} {{ changed.repository_error }}</InfoBanner>
          <InfoBanner v-else-if="changed.previous_removed === false && changed.previous_fingerprint" variant="warning">The new key works. The old one is still on the repository, remove it there: <code class="font-mono">{{ changed.previous_fingerprint }}</code></InfoBanner>
        </template>
        <CopyText v-if="found.public_key" :value="found.public_key" label="the public key" block />
        <Details>
          <DetailRow label="Fingerprint"><CopyText v-if="found.fingerprint" :value="found.fingerprint" label="the fingerprint" /><span v-else class="text-faint">Unknown</span></DetailRow>
          <DetailRow v-if="found.needed !== false" label="Repository"><span class="selectable break-all font-mono text-[12.5px]">{{ found.repository ?? app.repository }}</span></DetailRow>
          <DetailRow v-if="found.needed !== false" label="Where it is">
            <span v-if="found.registered">At {{ forge }}, added by Cipi{{ found.title ? ` as ${found.title}` : "" }}</span>
            <div v-else class="text-muted-foreground">
              <p>Not added by Cipi{{ !found.token && found.provider ? `, which has no token for ${forge} on this server` : "" }}. Add it to the repository as a deploy key, read only.</p>
              <ul v-if="found.where?.length" class="mt-1 list-disc pl-4 text-xs"><li v-for="line in found.where" :key="line">{{ line }}</li></ul>
            </div>
          </DetailRow>
        </Details>
        <Button v-if="!refused" variant="outline" size="sm" :disabled="active || isBusy('deploy-key')" :title="active ? 'Not while a deploy runs' : undefined" @click="make()"><Spinner v-if="isBusy('deploy-key')" class="size-3.5" />Make a new key</Button>
      </div>
    </Remote>
  </Section>
</template>
