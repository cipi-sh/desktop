<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";

import DataTable from "@/areas/servers/ui/DataTable.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { knock, listening, type Holder, type Knock } from "../api";
import { hostOf } from "../lib/domain";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";

/** What usually answers on a port. */
const USUAL: Record<number, string> = { 22: "SSH", 25: "SMTP", 53: "DNS", 80: "HTTP", 443: "HTTPS", 465: "SMTPS", 587: "SMTP", 993: "IMAPS", 1025: "Mail catcher", 3000: "Node", 3306: "MySQL or MariaDB", 5173: "Vite", 5432: "PostgreSQL", 6379: "Redis or Valkey", 7700: "Meilisearch", 8000: "artisan serve", 8080: "HTTP", 9000: "PHP-FPM or MinIO", 9200: "Elasticsearch", 11211: "Memcached", 27017: "MongoDB" };

const host = kept("ports.host", "");
const port = kept("ports.port", "443");
const answer = ref<{ what: string; knock: Knock } | null>(null);
const problem = ref<string | null>(null);
const knocking = ref(false);

const holders = ref<Holder[] | null>(null);
const trouble = ref<string | null>(null);
const words = ref("");
const shown = computed(() =>
  (holders.value ?? [])
    .map((h) => ({ ...h, key: `${h.port}-${h.pid}`, usual: USUAL[h.port] ?? "" }))
    .filter((h) => !words.value.trim() || `${h.port} ${h.program} ${h.usual}`.toLowerCase().includes(words.value.trim().toLowerCase())),
);

async function look(): Promise<void> {
  trouble.value = null;
  try {
    holders.value = await listening();
  } catch (error) {
    trouble.value = errorText(error);
  }
}
onMounted(look);

async function ask(): Promise<void> {
  const [name, number] = [hostOf(host.value), Number(port.value)];
  problem.value = null;
  answer.value = null;
  if (!Number.isInteger(number) || number < 1 || number > 65535) {
    problem.value = "A port goes from 1 to 65535.";
    return;
  }
  knocking.value = true;
  try {
    answer.value = { what: `${name}:${number}`, knock: await knock(name, number) };
  } catch (error) {
    problem.value = errorText(error);
  } finally {
    knocking.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <Section title="Another computer" description="Whether something answers on a port, from here.">
      <form class="flex gap-2" @submit.prevent="ask">
        <Input v-model="host" placeholder="server.example.com" aria-label="Host" class="flex-1 font-mono text-[13px]" />
        <Input v-model="port" placeholder="443" aria-label="Port" class="w-24 font-mono text-[13px]" />
        <Button type="submit" variant="outline" :disabled="knocking || !host.trim()"><Spinner v-if="knocking" class="size-4" /> Try</Button>
      </form>
      <p v-if="problem" class="mt-3 text-[13px] text-destructive" role="alert">{{ problem }}</p>
      <div v-if="answer" class="mt-3 text-[13px]" data-testid="knock">
        <Status v-if="answer.knock.state === 'open'" tone="ok">{{ answer.what }} is open: it answered in {{ answer.knock.millis }} ms</Status>
        <template v-else-if="answer.knock.state === 'closed'"><Status tone="warn">{{ answer.what }} is closed</Status><p class="mt-1 text-muted-foreground">The computer is there, and nothing listens on that port.</p></template>
        <template v-else><Status tone="bad">{{ answer.what }} does not answer</Status><p class="mt-1 text-muted-foreground">A firewall is in the way, or the computer is off.</p></template>
      </div>
    </Section>
    <Section title="This computer" description="The programs that listen, and on which port." :count="holders?.length" flush>
      <template #actions>
        <Input v-model="words" placeholder="Find a port or a program" aria-label="Find a port or a program" class="h-8 w-52 bg-card text-[13px]" />
        <Button variant="outline" size="icon" class="size-8" aria-label="Look again" title="Look again" @click="look"><RefreshCw /></Button>
      </template>
      <InfoBanner v-if="trouble" variant="destructive" class="m-4">{{ trouble }}</InfoBanner>
      <p v-else-if="!holders" class="flex items-center gap-2 px-5 py-4 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Looking</p>
      <DataTable
        v-else
        :rows="shown"
        :row-key="(r) => r.key"
        :columns="[{ key: 'port', label: 'Port', mono: true, class: 'w-20' }, { key: 'program', label: 'Program' }, { key: 'addresses', label: 'From', mono: true, from: 'md' }, { key: 'pid', label: 'Process', mono: true, align: 'right', class: 'w-24' }]"
        label="Programs that listen"
        :empty="words ? 'Nothing listens there.' : 'Nothing listens on this computer.'"
      >
        <template #program="{ row }"><span v-if="row.program">{{ row.program }}</span><span v-else class="text-muted-foreground">Of another user</span><span v-if="row.usual" class="ml-2 text-xs text-faint">{{ row.usual }}</span></template>
        <template #addresses="{ row }"><span :title="row.addresses.join(', ')">{{ row.addresses.some((a) => a === "*") ? "anywhere" : row.addresses.join(", ") }}</span></template>
      </DataTable>
    </Section>
  </div>
</template>
