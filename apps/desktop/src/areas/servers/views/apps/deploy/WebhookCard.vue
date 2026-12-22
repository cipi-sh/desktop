<script setup lang="ts">
import { Eye, EyeOff } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";

import { toServerError, type Reply } from "../../../api";
import { str } from "../../../lib/format";
import { confirm } from "../../../ui/confirm";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useServer, useServerData } from "../../../useServer";
import { useApp } from "../useApp";

/** What a push does, and the address and the secret the Git provider needs
 *  for it. The secret is asked for when shown, and not kept with the rest. */
interface Webhook {
  available?: boolean;
  reason?: string;
  mode?: string;
  url?: string;
  token?: string;
  branch?: string;
  auto?: boolean;
  ready?: boolean;
  needs?: string;
  provider?: string;
  registered?: boolean;
  in_sync?: boolean;
  public?: boolean;
}
const { api } = useServer();
const { name, path, data, key } = useApp();
const { run, isBusy } = useActions();
const without = ({ token: _, ...hook }: Webhook): Webhook => hook;
const hook = useServerData<Webhook>(data("webhook"), async (api) => without(await api.get<Webhook>(path("webhook"))));
const old = computed(() => {
  const error = hook.error.value ? toServerError(hook.error.value) : null;
  return error !== null && (error.unsupported || error.status === 503);
});
const auto = computed(() => hook.data.value?.auto !== false);
const secret = ref<string | null>(null);
const problem = ref<string | null>(null);
const pasted = ref(false);
const FORGES: Record<string, string> = { github: "GitHub", gitlab: "GitLab", bitbucket: "Bitbucket", gitea: "Gitea", forgejo: "Forgejo" };
const forge = computed(() => FORGES[str(hook.data.value?.provider).toLowerCase()] ?? (str(hook.data.value?.provider) || "the Git provider"));

async function show(): Promise<void> {
  if (secret.value !== null) {
    secret.value = null;
    return;
  }
  problem.value = null;
  try {
    secret.value = str((await api.get<Webhook>(path("webhook"))).token) || null;
    if (secret.value === null) problem.value = "The server did not give the secret.";
  } catch (e) {
    problem.value = toServerError(e).message;
  }
}
const setAuto = (on: boolean): Promise<boolean> =>
  run("webhook", (api) => api.put(path("webhook", "auto"), { auto: on }), { label: on ? "Deploy on push" : "Stop deploying on push", done: on ? "A push deploys" : "A push does nothing now", refresh: [key, "apps"], after: (reply) => hook.mutate((now) => ({ ...now, ...without((reply.data ?? {}) as Webhook), auto: on })) });

async function rotate(): Promise<void> {
  if (!(await confirm({ title: `Make a new webhook secret for ${name}?`, body: hook.data.value?.registered ? `Cipi gives it to ${forge.value} as well. The one in use stops working at once.` : `The one in use stops working at once. You then paste the new one at ${forge.value}.`, action: "Make a new secret" }))) return;
  problem.value = null;
  await run("webhook", (api) => api.post(path("webhook", "rotate"), undefined, { timeout: 60 }), {
    label: "New webhook secret",
    after: (reply: Reply) => {
      const next = (reply.data ?? {}) as Webhook;
      hook.mutate((now) => ({ ...now, ...without(next) }));
      pasted.value = reply.registered !== true;
      secret.value = reply.registered === true ? null : str(next.token) || null;
    },
  });
}
async function recreate(newSecret = false): Promise<void> {
  if (!(await confirm({ title: newSecret ? "Make a new webhook with a new secret?" : `Add the webhook at ${forge.value} again?`, body: "Cipi takes off the one it made there and adds it anew.", action: newSecret ? "Make it" : "Add it again", calm: !newSecret }))) return;
  await run("webhook", (api) => api.post(path("webhook", "recreate"), { rotate_secret: newSecret }), { label: `Webhook of ${name}`, done: "The webhook is in place", refresh: [data("webhook")] });
}
</script>

<template>
  <Section title="Deploy on push" description="The Git provider calls the server at every push, through a webhook.">
    <template v-if="hook.data.value?.available" #actions><Status :tone="!auto ? 'idle' : hook.data.value.ready === false || hook.data.value.in_sync === false ? 'warn' : 'ok'">{{ !auto ? "Off" : hook.data.value.ready === false ? "Not ready" : "On" }}</Status></template>
    <div v-if="old" class="flex items-center gap-3 text-[13px]">
      <p class="min-w-0 flex-1 text-muted-foreground">This server cannot show the webhook. It needs a newer Cipi. You can still have it made again at the Git provider.</p>
      <Button variant="outline" size="sm" :disabled="isBusy('webhook')" @click="recreate()">Add it again</Button>
      <Button variant="ghost" size="sm" :disabled="isBusy('webhook')" @click="recreate(true)">With a new secret</Button>
    </div>
    <Remote v-else v-slot="{ data: found }" :from="hook" what="The webhook" height="8rem" bare>
      <p v-if="!found.available" class="text-[13px] leading-relaxed text-muted-foreground">{{ found.public ? "The repository is public and not yours, so nobody can add a webhook to it for you. Press Deploy when you want its latest commit." : found.reason || "This app has no webhook." }}</p>
      <div v-else class="space-y-4">
        <div class="flex items-center gap-3 text-[13px]">
          <Switch :model-value="auto" :disabled="isBusy('webhook')" aria-label="Deploy on push" @update:model-value="setAuto" />
          <span>{{ auto ? "A push to" : "Pushes do nothing. A push to" }} <code class="font-mono text-[12.5px]">{{ found.branch || "main" }}</code> {{ auto ? "deploys." : "waits for you to deploy." }}</span>
        </div>
        <InfoBanner v-if="found.ready === false && found.needs" variant="warning">Pushes cannot deploy yet: {{ found.needs }}</InfoBanner>
        <InfoBanner v-if="found.registered && found.in_sync === false" variant="warning">{{ forge }} still calls the address this app had before. Add the webhook again to move it.</InfoBanner>
        <InfoBanner v-if="pasted" variant="warning">{{ forge }} still has the old secret and its pushes are refused. Paste the new one in the webhook of the repository.</InfoBanner>
        <Details>
          <DetailRow label="Address"><CopyText :value="found.url ?? ''" label="the address" /></DetailRow>
          <DetailRow label="Secret">
            <CopyText v-if="secret" :value="secret" label="the secret" /><span v-else class="font-mono text-[12.5px] text-muted-foreground">••••••••••••</span>
            <span v-if="problem" class="block text-xs text-destructive">{{ problem }}</span>
            <template #action>
              <Button variant="ghost" size="sm" @click="show"><component :is="secret ? EyeOff : Eye" />{{ secret ? "Hide" : "Show" }}</Button>
              <Button variant="outline" size="sm" :disabled="isBusy('webhook')" @click="rotate"><Spinner v-if="isBusy('webhook')" class="size-3.5" />New secret</Button>
            </template>
          </DetailRow>
          <DetailRow label="Answered by" :value="found.mode === 'agent' ? 'The app itself, through cipi/agent' : found.mode === 'app' ? 'Cipi, on the domain of the app' : 'Cipi, on the domain of the server'" />
          <DetailRow :label="`At ${forge}`">
            <span>{{ found.registered ? "Added by Cipi" : "Not added by Cipi. Add it there for push events, as JSON, with this address and secret." }}</span>
            <template v-if="found.registered" #action><Button variant="ghost" size="sm" :disabled="isBusy('webhook')" @click="recreate()">Add it again</Button></template>
          </DetailRow>
        </Details>
      </div>
    </Remote>
  </Section>
</template>
