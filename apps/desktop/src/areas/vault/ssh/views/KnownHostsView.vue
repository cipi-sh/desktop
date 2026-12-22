<script setup lang="ts">
import { Search, ServerOff, ShieldCheck } from "lucide-vue-next";
import { computed, onMounted, onUnmounted, ref } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Input from "@/components/ui/Input.vue";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { toastOnError } from "@/lib/toastActions";
import { humaniseAgo } from "@/lib/utils";

import { sshForgetHost, type KnownHost } from "../api";
import SshPage from "../components/SshPage.vue";
import { algorithmLabel, plural } from "../lib";
import { useSsh } from "../useSsh";

/** The host keys accepted in Cipi, and how to go back on one. */
const ssh = useSsh();
const { knownHosts, loading, error, refresh } = ssh;

const query = ref("");
const search = ref<InstanceType<typeof Input> | null>(null);
const forgetting = ref<KnownHost | null>(null);
const asking = ref(false);

const place = (h: KnownHost): string => (h.port === 22 ? h.host : `${h.host}:${h.port}`);
const names = (h: KnownHost): string =>
  ssh.connections.value
    .filter((c) => c.host === h.host && c.port === h.port)
    .map((c) => c.name)
    .join(", ");
const shown = computed(() =>
  [...knownHosts.value]
    .filter((h) => `${place(h)} ${names(h)} ${h.fingerprint}`.toLowerCase().includes(query.value.trim().toLowerCase()))
    .sort((a, b) => a.host.localeCompare(b.host, "en", { numeric: true })),
);
const inFile = computed(() => ssh.book.value?.known_hosts_file ?? 0);

async function drop(): Promise<void> {
  const host = forgetting.value;
  if (!host) return;
  await toastOnError(`Couldn't forget ${place(host)}`, async () => {
    await sshForgetHost(host.host, host.port);
    await refresh();
  });
}
let forget: () => void = () => {};
onMounted(() => (forget = registerViewActions({ find: () => search.value?.focus(), refresh: () => void refresh() })));
onUnmounted(() => forget());
</script>

<template>
  <SshPage title="Known hosts">
    <div class="h-full overflow-y-auto px-6 py-6">
      <div class="mx-auto max-w-[980px]">
        <p class="max-w-[68ch] text-[13px] leading-relaxed text-muted-foreground">
          The identity of each server you accepted. Cipi compares it every time, and stops if it changes.
          <template v-if="inFile">
            It also trusts the {{ plural(inFile, "key") }} in <span class="font-mono text-foreground">~/.ssh/known_hosts</span>.
          </template>
        </p>
        <AsyncState :loading="loading" :error="knownHosts.length ? null : error?.message" @retry="refresh">
          <EmptyState
            v-if="!knownHosts.length"
            class="mt-6"
            :icon="ShieldCheck"
            title="No server accepted yet"
            description="The first time you connect to a server, Cipi shows you its key and keeps it here."
          />
          <template v-else>
            <div class="relative mt-5 max-w-[360px]">
              <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
              <Input ref="search" v-model="query" class="bg-card pl-9" placeholder="Search hosts" aria-label="Search hosts" />
            </div>
            <table v-if="shown.length" class="mt-4 w-full table-fixed border bg-card text-[13px]">
              <thead>
                <tr class="border-b bg-background text-left text-xs text-muted-foreground">
                  <th class="w-[32%] px-4 py-2 font-medium">Host</th>
                  <th class="px-4 py-2 font-medium">Key</th>
                  <th class="w-[120px] px-4 py-2 font-medium">Accepted</th>
                  <th class="w-[92px] px-4 py-2"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="h in shown" :key="place(h)" class="border-b align-top last:border-b-0" :data-host="place(h)">
                  <td class="px-4 py-2.5">
                    <span class="selectable block truncate font-mono font-medium">{{ place(h) }}</span>
                    <span v-if="names(h)" class="block truncate text-xs text-muted-foreground">{{ names(h) }}</span>
                  </td>
                  <td class="px-4 py-2.5">
                    {{ algorithmLabel(h.algorithm) }}
                    <span class="selectable block break-all font-mono text-xs text-muted-foreground">{{ h.fingerprint }}</span>
                  </td>
                  <td class="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{{ humaniseAgo(h.added_at) }}</td>
                  <td class="px-2 py-1.5 text-right align-middle">
                    <Button
                      variant="ghost"
                      size="sm"
                      class="text-muted-foreground"
                      :aria-label="`Forget ${place(h)}`"
                      @click="((forgetting = h), (asking = true))"
                      >Forget</Button
                    >
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-else class="mt-6 border border-dashed px-4 py-8 text-center text-[13px] text-muted-foreground">
              No host matches “{{ query }}”.
            </p>
          </template>
        </AsyncState>
      </div>
    </div>
    <ConfirmDialog
      v-model:open="asking"
      :title="`Forget ${forgetting ? place(forgetting) : ''}?`"
      confirm-label="Forget"
      tone="danger"
      :icon="ServerOff"
      @confirm="drop"
    >
      The next time you connect, Cipi shows you its key again, as if it were the first time.
    </ConfirmDialog>
  </SshPage>
</template>
