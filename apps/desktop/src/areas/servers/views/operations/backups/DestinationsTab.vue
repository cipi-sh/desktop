<script setup lang="ts">
import { Cloud, HardDrive, KeyRound, Pencil, RefreshCw, Server as ServerIcon, Signal } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";

import { answerOf, segment } from "../../../api";
import { installKey, isStorageBox, typeOf, whereIs, type Backups, type Destination } from "../../../lib/backups";
import CopyText from "../../../ui/CopyText.vue";
import DataTable from "../../../ui/DataTable.vue";
import OnceDialog from "../../../ui/OnceDialog.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import Terminal from "../../../ui/Terminal.vue";
import { useActions, useServer } from "../../../useServer";
import S3Dialog from "./S3Dialog.vue";
import SftpDialog from "./SftpDialog.vue";

const props = defineProps<{ backups: Backups }>();
const { api } = useServer();
const { run, isBusy } = useActions();
const destinations = computed(() => props.backups.destinations ?? []);
const ICON = { local: HardDrive, s3: Cloud, sftp: ServerIcon };

const form = ref<{ type: "s3" | "sftp"; of: Destination | null } | null>(null);
const installing = ref<{ of: Destination; key: string; fresh: boolean } | null>(null);
const test = ref<{ name: string; ok: boolean; output: string } | null>(null);
const testing = ref("");
const reach = (name = ""): void => {
  testing.value = name || "*";
  void run("backups/test", (a) => a.post("/backups/destinations/test", name ? { name } : {}, { timeout: 120 }), {
    label: name ? `Test ${name}` : "Test every destination",
    accepted: (reply) => {
      const answer = answerOf<{ ok?: boolean; output?: string }>(reply);
      test.value = { name, ok: answer.ok === true, output: answer.output ?? "" };
    },
  }).finally(() => (testing.value = ""));
};
const showKey = (d: Destination): void =>
  void run("backups/key", () => api.get<{ public_key: string }>(`/backups/destinations/${segment(d.name)}/key`).then((k) => ({ data: k })), {
    label: `Read the key of ${d.name}`,
    accepted: (reply) => (installing.value = { of: d, key: answerOf<{ public_key: string }>(reply).public_key, fresh: false }),
  });
const remove = (d: Destination): void =>
  void run("backups/destinations", (a) => a.delete(`/backups/destinations/${segment(d.name)}`), {
    label: `Remove ${d.name}`,
    confirm: { title: `Remove the destination ${d.name}?`, body: "What is stored there stays, but Cipi no longer deletes its old runs. Its key is deleted from this server.", action: "Remove destination" },
    done: `${d.name} removed`,
    refresh: ["backups"],
  });

const secret = ref<string | null>(null);
const reveal = (): void =>
  void run("backups/key", () => api.get<{ key: string }>("/backups/key").then((k) => ({ data: k })), {
    label: "Show the backup key",
    confirm: { title: "Show the backup key?", body: "The server writes it in its trail and notifies its owner.", action: "Show key", calm: true, icon: KeyRound },
    refresh: ["backups"],
    accepted: (reply) => (secret.value = answerOf<{ key: string }>(reply).key),
  });
const rotate = (): void =>
  void run("backups/key", (a) => a.post("/backups/key/rotate"), {
    label: "Make a new backup key",
    confirm: { title: "Make a new backup key?", body: "The next runs use it. Those already stored still need the old one, which stays on the server: keep a copy of both.", action: "Make a new key" },
    done: "A new key is in use. Save it off the server too",
    refresh: ["backups"],
  });
</script>

<template>
  <Section title="Destinations" description="Where the archives go. Each one has a name, and profiles choose among them." flush>
    <template #actions>
      <Button v-if="destinations.length > 1" variant="ghost" size="sm" :disabled="isBusy('backups/test')" @click="reach()"><Signal /> Test all</Button>
      <Button variant="outline" size="sm" @click="form = { type: 'sftp', of: null }"><ServerIcon /> Add an SFTP server</Button>
      <Button size="sm" @click="form = { type: 's3', of: null }"><Cloud /> Add a bucket</Button>
    </template>
    <DataTable
      label="Backup destinations"
      :rows="destinations"
      :row-key="(d) => d.name"
      :columns="[
        { key: 'name', label: 'Destination' },
        { key: 'where', label: 'Where' },
        { key: 'profiles', label: 'Used by' },
        { key: 'actions', label: '', align: 'right', class: 'w-36' },
      ]"
    >
      <template #name="{ row }">
        <span class="flex items-center gap-2.5"><component :is="ICON[row.type] ?? Cloud" class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span><span class="block font-medium">{{ row.name }}</span><span class="block text-xs text-muted-foreground">{{ typeOf(row) }}</span></span></span>
      </template>
      <template #where="{ row }"><span class="selectable break-all font-mono text-[12.5px]">{{ whereIs(row) }}</span></template>
      <template #profiles="{ row }"><span v-if="row.profiles?.length">{{ row.profiles.join(", ") }}</span><span v-else class="text-faint">No profile</span></template>
      <template #actions="{ row }">
        <span v-if="row.type !== 'local'" class="inline-flex items-center gap-1">
          <Button variant="outline" size="sm" :disabled="isBusy('backups/test')" @click="reach(row.name)">{{ testing === row.name ? "Testing…" : "Test" }}</Button>
          <RowMenu
            :name="row.name"
            :busy="isBusy('backups/destinations')"
            :actions="[
              { label: 'Edit', icon: Pencil, run: () => (form = { type: row.type === 'sftp' ? 'sftp' : 's3', of: row }) },
              row.type === 'sftp' && { label: 'Show its key', icon: KeyRound, run: () => showKey(row) },
              { label: 'Remove', danger: true, blocked: row.profiles?.length ? `Take it out of ${row.profiles.join(', ')} first` : null, run: () => remove(row) },
            ]"
          />
        </span>
        <span v-else />
      </template>
    </DataTable>
    <div v-if="test" class="space-y-3 border-t p-5">
      <Status :tone="test.ok ? 'ok' : 'bad'">{{ test.ok ? (test.name ? `${test.name} answers` : "Every destination answers") : test.name ? `${test.name} cannot be reached` : "A destination cannot be reached" }}</Status>
      <Terminal v-if="test.output" :lines="test.output" title="cipi backup destination test" />
    </div>
  </Section>
  <Section title="Encryption key" description="Profiles that encrypt do it here, before anything leaves the server. The key is on this server only: without a copy elsewhere, losing the server means losing the encrypted archives too.">
    <template #actions>
      <Button v-if="backups.encryption_key" variant="ghost" size="sm" :disabled="isBusy('backups/key')" @click="rotate"><RefreshCw /> Make a new one</Button>
      <Button variant="outline" size="sm" :disabled="isBusy('backups/key')" @click="reveal"><KeyRound /> {{ backups.encryption_key ? "Show the key" : "Make and show it" }}</Button>
    </template>
    <Status :tone="backups.encryption_key ? 'ok' : 'idle'">{{ backups.encryption_key ? "A key is on this server. After a new one is made, the old ones stay beside it." : "No key yet: the first encrypted run makes it." }}</Status>
  </Section>

  <S3Dialog v-if="form?.type === 's3'" :backups="backups" :destination="form.of" @close="form = null" />
  <SftpDialog v-if="form?.type === 'sftp'" :backups="backups" :destination="form.of" @close="form = null" @added="(of, key) => (installing = { of, key, fresh: true })" />
  <OnceDialog
    v-if="installing"
    again
    :title="`Let this server into ${installing.of.name}`"
    note="Cipi made a key for this destination. The other side has to accept it, once."
    :rows="[{ label: 'Public key', value: installing.key }]"
    @close="installing = null"
  >
    <div class="space-y-2 text-[13px] leading-relaxed">
      <p v-if="isStorageBox(installing.of)">On your computer, save the key as <span class="font-mono text-[12.5px]">cipi-backup-{{ installing.of.name }}.pub</span> and run this. It asks for the password of the box, once. Turn on SSH support for the box first, in the Hetzner console.</p>
      <p v-else>On {{ installing.of.host }}, signed in as {{ installing.of.user }}:</p>
      <CopyText block label="command" :value="installKey(installing.of, installing.key)" />
      <p class="text-muted-foreground">Then test it from the list{{ installing.of.profiles?.length ? "" : ", and choose it in a profile" }}.</p>
    </div>
  </OnceDialog>
  <OnceDialog v-if="secret" again title="Backup key" note="Save it in a password manager, away from this server. To open an archive elsewhere, put the key in a file named key.txt:" :rows="[{ label: 'Key', value: secret, masked: true }]" @close="secret = null">
    <CopyText block label="command" value="openssl enc -d -aes-256-cbc -pbkdf2 -pass file:key.txt -in archive.enc -out archive" />
  </OnceDialog>
</template>
