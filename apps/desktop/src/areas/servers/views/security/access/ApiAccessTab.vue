<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { networkProblem } from "../../../lib/rules";
import ListEditor from "../../../ui/ListEditor.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useServerData } from "../../../useServer";

interface Whitelist {
  allow_all: boolean;
  entries: string[];
  client_ip?: string | null;
  file?: string;
}
/** Who may call the API, this app included: the server never drops the address
 *  the request comes from, so nobody locks themselves out from here. */
const list = useServerData("ip-whitelist", (api) => api.get<Whitelist>("/ip-whitelist"));
const { run, isBusy } = useActions();
const mine = computed(() => list.data.value?.client_ip ?? "");
const entries = computed(() => (list.data.value?.entries ?? []).filter((e) => e !== "*"));
const REFRESH = ["ip-whitelist"];

async function change(next: string[]): Promise<void> {
  const added = next.filter((e) => !entries.value.includes(e));
  const removed = entries.value.filter((e) => !next.includes(e));
  if (removed.includes(mine.value)) {
    await run("ip-whitelist", () => Promise.reject(new Error(`${mine.value} is the address this app calls from. Without it, the app could not reach the server any more.`)), { label: "Remove the address" });
    return;
  }
  if (!next.length) return openToAll();
  await run("ip-whitelist", (api) => api.put("/ip-whitelist", { entries: next, ensure_client_ip: true }), {
    label: "Change who may call the API",
    confirm: list.data.value?.allow_all
      ? { title: "Let only these addresses call the API?", body: `Now anyone with a token may, from anywhere. From now on only ${next.join(", ")}${mine.value && !next.includes(mine.value) ? ` and ${mine.value}, which this app calls from,` : ""} may.`, action: "Restrict it", calm: true }
      : removed.length
        ? { title: `Remove ${removed.join(", ")}?`, body: "Whatever calls the API from there is refused from now on, even with a good token.", action: "Remove address" }
        : undefined,
    done: added.length ? `${added.join(", ")} may call the API` : `${removed.join(", ")} may no longer call the API`,
    refresh: REFRESH,
  });
}
const openToAll = (): Promise<void> =>
  run("ip-whitelist", (api) => api.post("/ip-whitelist/allow-all"), {
    label: "Let any address call the API",
    confirm: { title: "Let any address call the API?", body: "A good token is still needed, but one that leaks then works from anywhere.", action: "Open it" },
    done: "Any address may call the API",
    refresh: REFRESH,
  }).then(() => undefined);
</script>

<template>
  <Remote v-slot="{ data }" :from="list" what="API addresses" height="220px">
    <Section title="Who may call the API" description="The addresses this app, scripts and MCP clients reach the server from. Whoever calls from elsewhere is refused, even with a good token.">
      <template #actions><Button v-if="!data.allow_all" variant="ghost" size="sm" :disabled="isBusy('ip-whitelist')" @click="openToAll">Open to any address</Button></template>
      <div class="space-y-5">
        <p><Status :tone="data.allow_all ? 'warn' : 'ok'">{{ data.allow_all ? "Any address, with a good token" : "Only the addresses below" }}</Status></p>
        <ListEditor :model-value="entries" label="Allowed addresses" placeholder="203.0.113.10 or 10.0.0.0/8" :empty="data.allow_all ? 'None: add one to let only it in.' : 'None.'" :check="networkProblem" :disabled="isBusy('ip-whitelist')" @update:model-value="change" />
        <InfoBanner v-if="mine">This app calls the server from {{ mine }}. It is always kept in the list, so you cannot lock yourself out from here. If your address changes often, allow a network, or reach the server through Zero Trust.</InfoBanner>
      </div>
      <template #note>Kept in {{ data.file ?? "/etc/cipi/api-ip-whitelist" }}. If you are locked out, on the server: sudo cipi api ip-whitelist</template>
    </Section>
  </Remote>
</template>
