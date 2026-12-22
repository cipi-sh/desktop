<script setup lang="ts">
import { Send } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";

import { ago, count } from "../../lib/format";
import CopyText from "../../ui/CopyText.vue";
import DetailRow from "../../ui/DetailRow.vue";
import Details from "../../ui/Details.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import Status, { type Tone } from "../../ui/Status.vue";
import { useActions, useServerData } from "../../useServer";

interface Forward {
  enabled: boolean;
  host?: string;
  port?: number;
  protocol?: string;
  tls?: boolean;
  apps?: "all" | string[];
  following?: string[];
  since?: string | null;
  rsyslog_running?: boolean;
}

/** Where the logs are copied to. The destination is chosen on the server only:
 *  whoever could change it from here could also hide what they did. */
const forward = useServerData("logs/forward", (api) => api.get<Forward>("/logs/forward"));
const { run, isBusy } = useActions();
const all = ref(false);
const state = computed((): { tone: Tone; word: string } => {
  const f = forward.data.value;
  if (!f?.enabled) return { tone: "idle", word: "Off" };
  return f.rsyslog_running === false ? { tone: "bad", word: "rsyslog is stopped" } : { tone: "ok", word: "On" };
});
const test = (): void => void run("logs/forward/test", (api) => api.post("/logs/forward/test"), { label: "Send a test line", done: "Test line sent: look for it where the logs go" });
</script>

<template>
  <Remote v-slot="{ data }" :from="forward" what="Log forwarding" optional>
    <Section title="Log forwarding" description="A copy of the system's, nginx's and the apps' logs, sent as they are written to a syslog server of your own.">
      <template #actions>
        <Button v-if="data.enabled" variant="outline" size="sm" :disabled="isBusy('logs/forward/test')" @click="test"><Send /> Send a test line</Button>
      </template>
      <Details v-if="data.enabled">
        <DetailRow label="State"><Status :tone="state.tone">{{ state.word }}</Status></DetailRow>
        <DetailRow label="To" :value="`${data.host}:${data.port}`" copy />
        <DetailRow label="Over" :value="`${(data.protocol ?? 'tcp').toUpperCase()}${data.tls ? ', encrypted' : ', not encrypted'}`" />
        <DetailRow label="Apps" :value="data.apps === 'all' || !data.apps ? 'Every app' : data.apps.join(', ')" />
        <DetailRow label="Since" :value="ago(data.since)" />
        <DetailRow label="Files">
          <button type="button" class="text-brand underline-offset-4 hover:underline" :aria-expanded="all" @click="all = !all">{{ count(data.following?.length ?? 0, "file") }}, {{ all ? "hide them" : "show them" }}</button>
          <ul v-if="all" class="selectable mt-1.5 space-y-0.5 pb-1 font-mono text-[12.5px] text-muted-foreground"><li v-for="file in data.following ?? []" :key="file">{{ file }}</li></ul>
        </DetailRow>
      </Details>
      <Status v-else tone="idle">Off. The logs stay on this server.</Status>
      <template #note>
        <span class="flex flex-wrap items-center gap-x-1.5">Where they go is set on the server only: <CopyText value="sudo cipi logs forward syslog logs.example.net:6514 --tls" label="command" /></span>
      </template>
    </Section>
  </Remote>
</template>
