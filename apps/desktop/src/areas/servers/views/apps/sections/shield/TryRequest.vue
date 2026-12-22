<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError } from "../../../../api";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import { useServer } from "../../../../useServer";
import { useApp } from "../../useApp";
import type { WafVerdict } from "./rules";

/** Asks the firewall about a request that never reaches the app. */
defineProps<{ usable: boolean }>();
const { path: at } = useApp();
const { api } = useServer();

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"].map((value) => ({ value, label: value }));
const method = ref("GET");
const path = ref("/?id=1' OR '1'='1");
const body = ref("");
const busy = ref(false);
const problem = ref<string | null>(null);
const verdict = ref<WafVerdict | null>(null);
const word = computed(() => {
  if (!verdict.value) return null;
  if (verdict.value.blocked) return { tone: "bad" as const, text: "Blocked" };
  return verdict.value.would_block ? { tone: "warn" as const, text: "Passes, because it only detects" } : { tone: "ok" as const, text: "Passes" };
});

async function ask(): Promise<void> {
  busy.value = true;
  problem.value = null;
  try {
    const data = method.value !== "GET" && body.value ? { data: body.value } : {};
    const reply = await api.post<WafVerdict>(at("waf", "test"), { path: path.value, method: method.value, ...data });
    verdict.value = reply.data ?? null;
  } catch (e) {
    verdict.value = null;
    problem.value = toServerError(e).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Section title="Try a request" description="The firewall reads it as it would a visitor's. Nothing reaches the app.">
    <form class="space-y-2" @submit.prevent="ask">
      <div class="flex gap-2">
        <Select v-model="method" :options="METHODS" class="h-9 w-24 text-[13px]" aria-label="Method" />
        <Input v-model="path" class="min-w-0 flex-1 font-mono text-[12.5px]" aria-label="Path and query" spellcheck="false" />
        <Button type="submit" variant="outline" :disabled="!usable || busy || !path.startsWith('/')"><Spinner v-if="busy" class="size-4" />Try it</Button>
      </div>
      <Input v-if="method !== 'GET'" v-model="body" class="font-mono text-[12.5px]" placeholder="name=a&message=<script>alert(1)</script>" aria-label="Body" spellcheck="false" />
    </form>
    <p v-if="!usable" class="mt-2 text-xs text-muted-foreground">For this the firewall has to be on for the app, detecting is enough, and its engine running.</p>
    <InfoBanner v-if="problem" variant="destructive" class="mt-3">{{ problem }}</InfoBanner>
    <div v-if="verdict && word" class="mt-4 border-t pt-4" aria-live="polite">
      <p class="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Status :tone="word.tone">{{ word.text }}</Status>
        <span class="tnum text-xs text-muted-foreground">score {{ verdict.score }}, stopped at {{ verdict.threshold }}, read in {{ verdict.ms }} ms</span>
      </p>
      <ul v-if="verdict.rules?.length" class="mt-2.5 space-y-1.5 text-xs leading-relaxed">
        <li v-for="rule in verdict.rules" :key="rule.id">
          <span class="font-mono font-medium">{{ rule.id }}</span> {{ rule.msg }}
          <span v-if="rule.data" class="selectable block break-all font-mono text-muted-foreground">{{ rule.data }}</span>
        </li>
      </ul>
      <p v-else class="mt-2 text-[13px] text-muted-foreground">No rule fired.</p>
    </div>
  </Section>
</template>
