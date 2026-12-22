<script setup lang="ts">
import { Link2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { MESH_RULES } from "../../../lib/zt";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Section from "../../../ui/Section.vue";
import TagInput from "../../../ui/TagInput.vue";
import { useActions, useFormErrors } from "../../../useServer";

const { run, isBusy } = useActions();
const errors = useFormErrors(["provider", "key", "hostname", "control_url", "tags"]);
const open = ref(false);
const more = ref(false);
const EMPTY = { provider: "tailscale" as "tailscale" | "netbird", key: "", hostname: "", control_url: "", tags: [] as string[], direct: false, accept_dns: false, accept_routes: false, ssh: false };
const f = ref({ ...EMPTY });
const netbird = computed(() => f.value.provider === "netbird");
const problem = (field: "key" | "hostname" | "control_url"): string | undefined => (f.value[field].trim() ? (MESH_RULES[field](f.value[field].trim()) ?? undefined) : undefined);
const valid = computed(() => !problem("key") && !problem("hostname") && !problem("control_url"));

function start(): void {
  errors.clear();
  f.value = { ...EMPTY, tags: [] };
  more.value = false;
  open.value = true;
}
const join = (): void => {
  const v = f.value;
  const body: Record<string, unknown> = { provider: v.provider };
  for (const field of ["key", "hostname", "control_url"] as const) if (v[field].trim()) body[field] = v[field].trim();
  for (const flag of ["direct", "accept_dns", "accept_routes"] as const) if (v[flag]) body[flag] = true;
  if (!netbird.value) {
    if (v.tags.length) body.tags = v.tags.map((t) => (t.startsWith("tag:") ? t : `tag:${t}`));
    if (v.ssh) body.ssh = true;
  }
  const label = netbird.value ? "NetBird" : "Tailscale";
  void run("zt/mesh", (api) => api.post("/zt/mesh", body, { timeout: 300 }), {
    label: `Join the ${label} network`,
    done: `The server is on the ${label} network`,
    form: errors,
    refresh: ["zt", "firewall"],
    accepted: () => {
      open.value = false;
      f.value = { ...EMPTY, tags: [] };
    },
  });
};
const STEPS = [
  ["Join", "The server installs the client, signs in with a key and lets the network through its firewall. Nothing is closed."],
  ["Sign in once over it", "From a device of the network, with ssh. That proves the way in works."],
  ["Close what you want", "SSH, then the web ports if the sites are private. Each one is opened again the same way."],
];
</script>

<template>
  <Section title="Private network" description="Tailscale or NetBird: you reach the server on a private address that only your devices see, so SSH and the API need not be open to the internet.">
    <template #actions><Button variant="outline" size="sm" @click="start"><Link2 /> Join a network</Button></template>
    <ol class="grid gap-5 md:grid-cols-3">
      <li v-for="([title, text], i) in STEPS" :key="title" class="text-[13px]">
        <p class="font-medium"><span class="mr-1.5 font-mono text-xs text-faint">{{ i + 1 }}</span>{{ title }}</p>
        <p class="mt-1 leading-relaxed text-muted-foreground">{{ text }}</p>
      </li>
    </ol>
  </Section>
  <FormDialog v-model:open="open" title="Join a private network" action="Join network" width="lg" :busy="isBusy('zt/mesh')" :disabled="!valid" :errors="errors" @submit="join">
    <SegmentedControl v-model="f.provider" variant="plain" size="md" aria-label="Network" :options="[{ value: 'tailscale', label: 'Tailscale' }, { value: 'netbird', label: 'NetBird' }]" />
    <Field
      v-slot="{ id, invalid }"
      :label="netbird ? 'Setup key' : 'Auth key'"
      :hint="
        netbird
          ? 'Made in NetBird under Setup Keys. One use is enough. Empty: a client already connected on the server is taken as it is.'
          : 'Made in the Tailscale console under Settings, Keys. One use is enough, and give it a tag: a tagged machine has a key that never expires. Empty: a client already connected on the server is taken as it is.'
      "
      :error="errors.fields.value.key ?? problem('key')"
      ><Input :id="id" v-model="f.key" type="password" class="font-mono" :placeholder="netbird ? 'XXXXXXXX-XXXX-…' : 'tskey-auth-…'" autocomplete="off" spellcheck="false" :aria-invalid="invalid"
    /></Field>
    <button type="button" class="text-[13px] text-brand underline-offset-4 hover:underline" :aria-expanded="more" @click="more = !more">{{ more ? "Fewer options" : "More options" }}</button>
    <template v-if="more">
      <Field v-slot="{ id, invalid }" label="Name on the network" optional hint="Without it, the server's hostname." :error="errors.fields.value.hostname ?? problem('hostname')"><Input :id="id" v-model="f.hostname" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-if="!netbird" v-slot="{ id }" label="Tags" optional :error="errors.fields.value.tags"><TagInput :id="id" v-model="f.tags" label="Tags" placeholder="cipi" :check="MESH_RULES.tag" /></Field>
      <Field v-slot="{ id, invalid }" label="Coordination server" optional :hint="netbird ? 'For a NetBird of your own.' : 'For a Headscale of your own.'" :error="errors.fields.value.control_url ?? problem('control_url')"><Input :id="id" v-model="f.control_url" class="font-mono" :placeholder="netbird ? 'https://netbird.example.com' : 'https://headscale.example.com'" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <div class="space-y-2.5">
        <Check v-model="f.direct" label="Direct connections" hint="Opens the UDP port of the client, so that devices connect straight to the server instead of through a relay." />
        <Check v-model="f.accept_dns" label="Let the network set the server's DNS" />
        <Check v-model="f.accept_routes" label="Accept the routes of other machines" />
        <Check v-if="!netbird" v-model="f.ssh" label="Tailscale SSH" hint="The policy of the tailnet says who signs in, instead of the keys on the server." />
      </div>
    </template>
    <p v-if="isBusy('zt/mesh')" class="text-[13px] text-muted-foreground">Installing the client and signing in. This takes a minute or two.</p>
  </FormDialog>
</template>
