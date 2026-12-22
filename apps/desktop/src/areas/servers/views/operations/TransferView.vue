<script setup lang="ts">
import { PlugZap, Upload } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { RouterLink } from "vue-router";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import { answerOf, serverApi, toServerError } from "../../api";
import { DESTINATION_RULES } from "../../lib/backups";
import { isPort } from "../../lib/rules";
import { moves, sshHost, transferSummary, verdict, type Check as Checked } from "../../lib/transfer";
import Check from "../../ui/Check.vue";
import CopyText from "../../ui/CopyText.vue";
import Field from "../../ui/Field.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useIntroductions, type Introduction } from "../../useIntroductions";
import { useActions, useFormErrors, useServer, useServerData } from "../../useServer";
import { useServers } from "../../useServers";
import { previewOf, typeLabel, type App } from "../apps/app";

/** Copies apps to another server. This one exports and sends: the app only
 *  introduces the two when it knows both. */
const { id, server } = useServer();
const { servers } = useServers();
const { run, isBusy } = useActions();
const apps = useServerData("apps", (api) => api.get<App[]>("/apps"));
const list = computed(() => apps.data.value ?? []);
const movable = computed(() => list.value.filter(moves));
const node = computed(() => list.value.filter((a) => !moves(a)));
const key = useServerData("sync/key", (api) => api.get<{ key: string; fingerprint?: string }>("/sync/key"));

const scope = ref<"all" | "chosen">("all");
const chosen = ref<string[]>([]);
const withDb = ref(true);
const withStorage = ref(true);
const names = computed(() => (scope.value === "all" ? movable.value.map((a) => a.app) : chosen.value));
const pick = (app: string, on: boolean): void => {
  chosen.value = on ? [...chosen.value, app] : chosen.value.filter((a) => a !== app);
};

const others = computed(() => servers.value.filter((s) => s.id !== id && !s.paused));
const OTHER = "";
const peerId = ref(others.value[0]?.id ?? OTHER);
const peer = computed(() => others.value.find((s) => s.id === peerId.value) ?? null);
const host = ref("");
const port = ref("22");
watch(peer, (p) => ((host.value = p ? sshHost(p) : ""), (port.value = "22")), { immediate: true });
const target = computed(() => peer.value?.name ?? host.value.trim());
const hostProblem = computed(() => (host.value.trim() ? (DESTINATION_RULES.host(host.value.trim()) ?? undefined) : undefined));

const errors = useFormErrors(["host", "port", "apps"]);
const found = ref<{ check: Checked; host: string; port: string } | null>(null);
const note = ref("");
const introductions = useIntroductions(id);
/** Those still in the app: a server that left it cannot be asked to forget. */
const introduced = computed(() => introductions.list.value.filter((i) => servers.value.some((s) => s.id === i.to)));
const keep = ref(false);
const current = computed(() => (found.value && found.value.host === host.value.trim() && found.value.port === port.value ? found.value.check : null));
const answer = computed(() => (current.value ? verdict(current.value, peer.value !== null) : null));

const checkIt = (): void =>
  void run(
    "sync/check",
    async (api) => {
      note.value = "";
      const mine = key.data.value?.key;
      if (peer.value && mine) {
        try {
          const added = answerOf<{ changed?: boolean }>(await serverApi(peer.value.id).post("/sync/trust", { key: mine }));
          if (added.changed !== false) introductions.add({ to: peer.value.id, name: peer.value.name, key: mine });
        } catch (e) {
          note.value = `The key of this server could not be added on ${peer.value.name}: ${toServerError(e).message}`;
        }
      }
      return api.post("/sync/check", { host: host.value.trim(), port: Number(port.value) }, { timeout: 90 });
    },
    { label: "Check the connection", form: errors, accepted: (reply) => (found.value = { check: answerOf<Checked>(reply), host: host.value.trim(), port: port.value }) },
  );
const forget = (made: Introduction): void =>
  void run("sync/trust", () => serverApi(made.to).delete("/sync/trust", { body: { key: made.key } }), {
    label: `Take the key of this server out of ${made.name}`,
    done: `${made.name} no longer trusts this server`,
    accepted: () => {
      introductions.drop(made.to);
      found.value = null;
    },
  });
const start = (): void => {
  const to = peer.value?.id;
  void run("sync/push", (api) => api.post("/sync/push", { host: host.value.trim(), port: Number(port.value), apps: scope.value === "all" ? [] : names.value, with_db: withDb.value, with_storage: withStorage.value }), {
    label: `Transfer to ${target.value}`,
    confirm: { title: `Send ${scope.value === "all" ? "every app" : names.value.length === 1 ? names.value[0] : `${names.value.length} apps`} to ${target.value}?`, body: transferSummary(names.value, scope.value === "all", withDb.value, withStorage.value, target.value), action: "Start transfer", calm: true, icon: Upload },
    form: errors,
    show: true,
    after: () => {
      const made = introductions.list.value.find((i) => i.to === to);
      if (made && keep.value) introductions.drop(made.to);
      else if (made) forget(made);
    },
  });
};
const ready = computed(() => answer.value?.ready === true && names.value.length > 0);
</script>

<template>
  <ServerPage title="Transfer" :refreshing="apps.refreshing.value" @refresh="apps.refresh()">
    <Remote v-slot="{}" :from="apps" what="Transfer" height="360px">
      <p class="max-w-[76ch] text-[13px] leading-relaxed text-muted-foreground">Copies apps of {{ server?.name }} to another Cipi server: their settings, .env and deploy recipe, and their data if you ask. Nothing is removed or stopped here, and visitors keep coming here until you move the DNS.</p>
      <Section title="What to send" flush>
        <template #actions><SegmentedControl v-model="scope" variant="plain" size="md" aria-label="What to send" :options="[{ value: 'all', label: `Every app (${movable.length})` }, { value: 'chosen', label: 'Some apps' }]" /></template>
        <div v-if="scope === 'chosen'" class="grid gap-x-6 gap-y-3 border-b p-5 sm:grid-cols-2 xl:grid-cols-3">
          <Check v-for="a in list" :key="a.app" :model-value="chosen.includes(a.app)" :label="a.app" :hint="moves(a) ? [a.domain, previewOf(a) ? `preview of ${previewOf(a)}` : typeLabel(a)].filter(Boolean).join(', ') : 'A Node app: it is not sent'" :disabled="!moves(a)" @update:model-value="pick(a.app, $event)" />
        </div>
        <div class="grid gap-x-6 gap-y-3 p-5 sm:grid-cols-2">
          <Check v-model="withDb" label="With their databases" hint="Dumped here and restored there. An app that is already there has its database replaced." />
          <Check v-model="withStorage" label="With their uploaded files" hint="The shared/storage folder of each app. It can be large." />
        </div>
        <template v-if="node.length" #note>{{ node.map((a) => a.app).join(", ") }}: Node apps are not sent. Create them on the other server, their code comes from Git.</template>
      </Section>
      <Remote v-slot="{}" :from="key" what="The key this server sends with" height="280px">
        <Section title="Where to" description="The address is the one this server reaches the other on, over SSH: its public address, or a private one they share.">
          <form class="space-y-5" @submit.prevent="checkIt">
            <div class="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6.5rem]">
              <Field v-slot="{ id: control }" label="Server"><Select :id="control" v-model="peerId" class="h-9 w-full" aria-label="Server" :options="[...others.map((s) => ({ value: s.id, label: s.name })), { value: OTHER, label: 'One that is not in this app' }]" /></Field>
              <Field v-slot="{ id: control, invalid }" label="Address" :error="errors.fields.value.host ?? hostProblem"><Input :id="control" v-model="host" class="font-mono" placeholder="203.0.113.9" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
              <Field v-slot="{ id: control, invalid }" label="SSH port" :error="errors.fields.value.port"><Input :id="control" v-model="port" type="number" class="font-mono" :aria-invalid="invalid" /></Field>
            </div>
            <template v-if="peer">
              <p class="text-[13px] leading-relaxed text-muted-foreground">Checking adds the key of {{ server?.name }} to {{ peer.name }}, so that it may send there. It is taken out again when the transfer ends.</p>
              <Check v-model="keep" :label="`Keep trusting ${server?.name ?? 'this server'} on ${peer.name}`" hint="For transfers you will repeat. Trusted means that its cipi user can sign in there." />
            </template>
            <div v-else-if="key.data.value" class="space-y-2 text-[13px] leading-relaxed">
              <p>The other server has to trust this one first. On it, run <CopyText value="sudo cipi sync trust" label="command" /> and paste this key:</p>
              <CopyText block label="key" :value="key.data.value.key" />
              <p class="text-xs text-muted-foreground">Fingerprint {{ key.data.value.fingerprint }}. To take it back, there: sudo cipi sync untrust --key="…"</p>
            </div>
            <InfoBanner v-if="note" variant="warning">{{ note }}</InfoBanner>
            <InfoBanner v-if="errors.message.value" variant="destructive">{{ errors.message.value }}</InfoBanner>
            <div class="flex flex-wrap items-center gap-4">
              <Button type="submit" variant="outline" :disabled="!host.trim() || !!hostProblem || !isPort(port) || isBusy('sync/check')"><PlugZap /> {{ isBusy("sync/check") ? "Checking…" : "Check the connection" }}</Button>
              <Status v-if="answer" :tone="answer.tone" class="min-w-0 flex-1">{{ answer.text }}</Status>
            </div>
          </form>
        </Section>
        <Section title="Send" description="One archive, encrypted on this server before it leaves, over SSH. Its passphrase is made for this transfer only, goes straight to the other server, and is never shown or kept. The archive is deleted on both when it ends.">
          <div class="flex flex-wrap items-center gap-4">
            <Button :disabled="!ready || isBusy('sync/push')" @click="start"><Upload /> Start transfer</Button>
            <span class="text-[13px] text-muted-foreground">{{ !answer?.ready ? "Check the connection first." : names.length ? transferSummary(names, scope === "all", withDb, withStorage, target) : "Choose at least one app." }}</span>
          </div>
          <template v-if="!isBusy('sync/push')">
            <div v-for="i in introduced" :key="i.to" class="mt-4 flex flex-wrap items-center gap-2 border-t pt-4 text-[13px]">
              <span class="flex-1">{{ i.name }} still trusts the key of this server, added by a check.</span>
              <Button variant="ghost" size="sm" @click="introductions.drop(i.to)">Leave it there</Button>
              <Button variant="outline" size="sm" :disabled="isBusy('sync/trust')" @click="forget(i)">Take it out</Button>
            </div>
          </template>
        </Section>
      </Remote>
      <Section title="After a transfer">
        <ul class="list-disc space-y-1.5 pl-4 text-[13px] leading-relaxed text-muted-foreground">
          <li>Apps that were not there are created, with their user, PHP, nginx, workers, crons and deploy key. Those that were are updated.</li>
          <li>Move the DNS of each domain when the copy looks right. Its certificate is issued there once the DNS points at it.</li>
          <li>This server keeps everything. Delete the apps here when the other one has taken over.</li>
          <li>
            To bring apps here, start from the server that has them<template v-if="others.length">: <template v-for="(s, i) in others" :key="s.id">{{ i ? ", " : "" }}<RouterLink :to="`/servers/${s.id}/transfer`" class="font-medium text-foreground underline underline-offset-4">{{ s.name }}</RouterLink></template></template
            >.
          </li>
        </ul>
      </Section>
    </Remote>
  </ServerPage>
</template>
