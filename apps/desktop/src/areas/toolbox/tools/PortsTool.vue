<script setup lang="ts">
import { ExternalLink, RefreshCw } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref } from "vue";

import DataTable from "@/areas/servers/ui/DataTable.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";

import { knock, listening, type Holder, type Knock } from "../api";
import { hostOf, portOf } from "../lib/domain";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { ASKED, isHere, isPort, NOT_HTTP, USUAL, WITH_TLS } from "../lib/ports";
import { recentOf, remember } from "../lib/recent";
import { errorText } from "../lib/words";
import NextSteps, { type Step } from "../ui/NextSteps.vue";
import QuickPicks from "../ui/QuickPicks.vue";

const host = kept("ports.host", "");
const port = kept("ports.port", "443");
const recent = recentOf("ports");
const answer = ref<{ host: string; port: number; knock: Knock } | null>(null);
const problem = ref<string | null>(null);
const knocking = ref(false);
const elsewhere = ref<HTMLElement | null>(null);
let turn = 0;

const holders = ref<Holder[] | null>(null);
const trouble = ref<string | null>(null);
const looking = ref(false);
const words = ref("");
const shown = computed(() =>
  (holders.value ?? [])
    .map((h) => ({ ...h, key: `${h.port}-${h.pid}`, usual: USUAL[h.port] ?? "" }))
    .filter((h) => !words.value.trim() || `${h.port} ${h.program ?? ""} ${h.usual}`.toLowerCase().includes(words.value.trim().toLowerCase())),
);
const none = computed(() => {
  const asked = words.value.trim();
  if (!asked) return "Nothing listens on this computer.";
  return /^\d+$/.test(asked) ? `Nothing listens on port ${asked}: it is free.` : `No program called ${asked} listens.`;
});

async function look(): Promise<void> {
  trouble.value = null;
  looking.value = true;
  try {
    holders.value = await listening();
  } catch (error) {
    trouble.value = errorText(error);
  } finally {
    looking.value = false;
  }
}
onMounted(look);

async function ask(): Promise<void> {
  const name = hostOf(host.value);
  if (!name) return;
  // `example.com:8443` in the first field says the port too.
  const given = portOf(host.value);
  if (given !== null) {
    host.value = name;
    port.value = String(given);
  }
  const number = Number(port.value);
  problem.value = null;
  if (!isPort(number)) {
    answer.value = null;
    problem.value = "A port goes from 1 to 65535.";
    return;
  }
  const mine = ++turn;
  knocking.value = true;
  try {
    const said = await knock(name, number);
    if (mine !== turn) return;
    answer.value = { host: name, port: number, knock: said };
    remember("ports", `${name}:${number}`);
  } catch (error) {
    if (mine !== turn) return;
    answer.value = null;
    problem.value = errorText(error);
  } finally {
    if (mine === turn) {
      knocking.value = false;
      // The list above is long: what was found out is not to be looked for.
      void nextTick(() => elsewhere.value?.scrollIntoView?.({ block: "nearest" }));
    }
  }
}

function usual(number: number): void {
  port.value = String(number);
  if (host.value.trim()) void ask();
}

/** A port alone, or one of this computer, is in the list; the others are asked. */
function take(text: string): void {
  const typed = text.trim();
  const name = /^\d+$/.test(typed) ? "" : hostOf(typed);
  const number = name ? portOf(typed) : Number(typed);
  if (!name || isHere(name)) {
    words.value = number ? String(number) : "";
    return;
  }
  host.value = name;
  if (!number) return;
  port.value = String(number);
  void ask();
}

function clear(): void {
  turn++;
  host.value = "";
  port.value = "443";
  words.value = "";
  answer.value = null;
  problem.value = null;
  knocking.value = false;
}

const next = computed<Step[]>(() => {
  if (answer.value?.knock.state !== "open") return [];
  const text = `${answer.value.host}:${answer.value.port}`;
  return [
    ...(WITH_TLS.includes(answer.value.port) ? [{ tool: "certificate", act: "Check its certificate", text }] : []),
    ...(NOT_HTTP.includes(answer.value.port) ? [] : [{ tool: "request", act: "Send it a request", text: answer.value.port === 80 ? `http://${answer.value.host}` : text }]),
  ];
});

useTool("ports", { take, clear, empty: () => !host.value && !words.value && !answer.value && !problem.value, again: () => void look() });
</script>

<template>
  <div class="space-y-7">
    <Section title="On this computer" description="The programs that listen, and on which port. Look here when an address is already in use." :count="holders?.length" flush>
      <template #actions>
        <Input v-model="words" placeholder="Find a port or a program" aria-label="Find a port or a program" class="h-8 w-56 bg-card text-[13px]" />
        <Button variant="outline" size="icon" class="size-8 bg-card" aria-label="Look again" title="Look again" :disabled="looking" @click="look"><RefreshCw :class="looking ? 'animate-spin' : ''" /></Button>
      </template>
      <InfoBanner v-if="trouble" variant="destructive" class="m-4">{{ trouble }}</InfoBanner>
      <p v-else-if="!holders" class="flex items-center gap-2 px-5 py-4 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Looking for what listens</p>
      <div v-else class="max-h-[26rem] overflow-y-auto">
        <DataTable
          :rows="shown"
          :row-key="(r) => r.key"
          :columns="[{ key: 'port', label: 'Port', mono: true, class: 'w-20' }, { key: 'program', label: 'Program' }, { key: 'addresses', label: 'Who can reach it', from: 'md' }, { key: 'pid', label: 'Process', mono: true, align: 'right', class: 'w-24' }, { key: 'open', label: '', align: 'right', class: 'w-16' }]"
          label="Programs that listen"
          :empty="none"
        >
          <template #program="{ row }"><span v-if="row.program">{{ row.program }}</span><span v-else class="text-muted-foreground">Of another user</span><span v-if="row.usual" class="ml-2 text-xs text-faint">{{ row.usual }}</span></template>
          <template #addresses="{ row }"><span class="text-muted-foreground" :title="row.addresses.join(', ')">{{ row.addresses.some((a) => a === "*") ? "The whole network" : row.addresses.every(isHere) ? "Only this computer" : row.addresses.join(", ") }}</span></template>
          <template #open="{ row }"><Button v-if="!NOT_HTTP.includes(row.port)" variant="ghost" size="icon" class="size-7 text-muted-foreground" :aria-label="`Open port ${row.port} in the browser`" title="Open it in the browser" @click="openInBrowser(`${WITH_TLS.includes(row.port) ? 'https' : 'http'}://localhost:${row.port}`)"><ExternalLink class="!size-3.5" /></Button><span v-else /></template>
        </DataTable>
      </div>
    </Section>
    <div ref="elsewhere">
      <Section title="On another computer" description="Whether something answers on a port of a server, seen from here.">
        <form class="flex gap-2" @submit.prevent="ask">
          <Input v-model="host" placeholder="server.example.com" aria-label="Host" class="flex-1 font-mono text-[13px]" />
          <Input v-model="port" placeholder="443" aria-label="Port" class="w-24 font-mono text-[13px]" />
          <Button type="submit" :disabled="knocking || !host.trim()"><Spinner v-if="knocking" class="size-4 text-current" /> Check the port</Button>
        </form>
        <div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
          <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Usual ports">
            <button v-for="p in ASKED" :key="p" type="button" class="flex h-7 items-center gap-1.5 border px-2.5 text-xs transition-colors hover:border-brand/60 hover:bg-selected" :class="port === String(p) ? 'border-brand/60 bg-selected' : 'bg-card'" @click="usual(p)"><span class="font-mono">{{ p }}</span><span class="text-muted-foreground">{{ USUAL[p]?.split(" or ")[0] }}</span></button>
          </div>
          <QuickPicks :recent="recent" :current="`${host}:${port}`" @pick="take" />
        </div>
        <p v-if="problem" class="mt-4 text-[13px] text-destructive" role="alert">{{ problem }}</p>
        <div v-if="answer" class="mt-4 space-y-3 text-[13px] transition-opacity" :class="knocking ? 'opacity-50' : ''" data-testid="knock">
          <Status v-if="answer.knock.state === 'open'" tone="ok">{{ answer.host }}:{{ answer.port }} is open: it answered in {{ answer.knock.millis }} ms</Status>
          <div v-else-if="answer.knock.state === 'closed'"><Status tone="warn">{{ answer.host }}:{{ answer.port }} is closed</Status><p class="mt-1 text-muted-foreground">The computer is there, and nothing listens on that port.</p></div>
          <div v-else><Status tone="bad">{{ answer.host }}:{{ answer.port }} does not answer</Status><p class="mt-1 text-muted-foreground">A firewall is in the way, or the computer is off.</p></div>
          <NextSteps :steps="next" />
        </div>
      </Section>
    </div>
  </div>
</template>
