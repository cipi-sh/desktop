<script setup lang="ts">
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { ago, count, size } from "../../../lib/format";
import AppLinks from "../../../ui/AppLinks.vue";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Meter from "../../../ui/Meter.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useServerData } from "../../../useServer";

interface Encryption {
  enabled: boolean;
  unlocked?: boolean;
  backing?: string;
  device?: string;
  cipher?: string;
  key?: string;
  groups?: string[];
  paths?: number;
  mounted_paths?: number;
  plain_copies?: number;
  size_bytes?: number;
  used_bytes?: number;
  cpu_aes?: boolean;
  created_at?: string | null;
  apps?: string[];
}
/** Read only: whoever holds this app must not hold the key of the disk too. */
const encryption = useServerData("encryption", (api) => api.get<Encryption>("/encryption"));
</script>

<template>
  <Remote v-slot="{ data }" :from="encryption" what="Encryption at rest" height="280px">
    <InfoBanner v-if="data.enabled && data.unlocked === false" variant="destructive">Locked: the apps and the databases wait for it. On the server: sudo cipi encryption unlock</InfoBanner>
    <Section title="Encryption at rest" description="An encrypted volume holds the homes of the apps, the databases and the logs. A disk taken out of the server, or a snapshot of it, cannot be read. Nothing changes for the apps.">
      <Details v-if="data.enabled">
        <DetailRow label="State"><Status :tone="data.unlocked === false ? 'bad' : 'ok'">{{ data.unlocked === false ? "Locked" : `On, since ${ago(data.created_at)}` }}</Status></DetailRow>
        <DetailRow label="Holds" :value="`${(data.groups ?? []).join(', ') || 'nothing yet'}: ${data.mounted_paths ?? 0} of ${count(data.paths ?? 0, 'folder')}`" />
        <DetailRow label="Space">
          <span class="flex items-center gap-3 whitespace-nowrap">{{ size(data.used_bytes) }} of {{ size(data.size_bytes) }}<span class="w-32"><Meter :percent="data.size_bytes ? ((data.used_bytes ?? 0) / data.size_bytes) * 100 : null" label="Encrypted volume" /></span></span>
        </DetailRow>
        <DetailRow label="Apps"><AppLinks :apps="data.apps ?? []" /></DetailRow>
        <DetailRow label="Key" :value="data.key === 'keyfile' ? 'A file on this server: it unlocks by itself when it starts. It protects a disk taken away, not a running server.' : 'A passphrase: after every restart the server waits for it.'" />
        <DetailRow label="Volume" :value="`${data.device ?? '-'}, in ${data.backing ?? '-'}`" mono />
        <DetailRow label="Cipher" :value="`${data.cipher ?? '-'}${data.cpu_aes === false ? ', without help from the CPU: disks are slower' : ''}`" mono />
        <DetailRow v-if="data.plain_copies" label="Not encrypted copies" :value="`${count(data.plain_copies, 'folder')} left beside the volume. Delete them with cipi encryption clean`" />
      </Details>
      <Status v-else tone="idle">Off: the apps, the databases and the logs are on the plain disk.</Status>
    </Section>
    <Section title="Only on the server" description="Turning it on or off, unlocking it and changing its passphrase are never done from here: whoever holds this app must not hold the key too.">
      <Details>
        <template v-if="data.enabled">
          <DetailRow label="Unlock after a restart"><CopyText value="sudo cipi encryption unlock" label="command" /></DetailRow>
          <DetailRow label="Change the passphrase"><CopyText value="sudo cipi encryption passphrase" label="command" /></DetailRow>
        </template>
        <template v-else>
          <DetailRow label="See what it takes"><CopyText value="sudo cipi encryption check --size=40G" label="command" /></DetailRow>
          <DetailRow label="Turn it on"><CopyText value="sudo cipi encryption enable --size=40G" label="command" /></DetailRow>
        </template>
      </Details>
    </Section>
  </Remote>
</template>
