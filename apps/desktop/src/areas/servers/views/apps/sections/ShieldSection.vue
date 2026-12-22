<script setup lang="ts">
import { ShieldCheck, ShieldOff } from "lucide-vue-next";
import { computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

import Figure from "../../../ui/Figure.vue";
import Figures from "../../../ui/Figures.vue";
import PageTabs from "../../../ui/PageTabs.vue";
import Remote from "../../../ui/Remote.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import SaveBar from "../../../ui/SaveBar.vue";
import { useDraft } from "../../../useDraft";
import { dataKey, useActions, useServer, useServerData } from "../../../useServer";
import { useTab } from "../../../useTab";
import { useApp } from "../useApp";
import { number } from "./parts/numbers";
import Addresses from "./shield/Addresses.vue";
import Events from "./shield/Events.vue";
import Firewall from "./shield/Firewall.vue";
import RateLimits from "./shield/RateLimits.vue";
import Refused from "./shield/Refused.vue";
import { addressProblem, changedParts, countRules, denyAddress, excludeRule, PARTS, rulesOf, rulesProblem, toSend, type Shield } from "./shield/rules";
import TryRequest from "./shield/TryRequest.vue";

/** What the app refuses before it runs. Changes gather in a draft and are applied at once. */
const { name, path, data } = useApp();
const { id } = useServer();
const { run, isBusy } = useActions();
const route = useRoute();
const router = useRouter();

const from = useServerData<Shield>(data("shield"), (api) => api.get(path("shield")));
const live = computed(() => from.data.value ?? {});
const source = computed(() => rulesOf(live.value));
const draft = useDraft(dataKey(id, data("shield-draft")), () => source.value);
const parts = computed(() => changedParts(source.value, draft.value.value));
const busy = computed(() => isBusy(`shield/${name}`));
const day = computed(() => live.value.waf?.last_24h ?? { blocked: 0, would_block: 0, flagged: 0 });
const bare = computed(() => !live.value.active && source.value.waf.mode === "off" && !parts.value.length);

const tab = useTab(["rules", "firewall", "events"]);
const tabs = computed(() => [
  { value: "rules" as const, label: "Rules", count: countRules(draft.value.value) },
  { value: "firewall" as const, label: "Firewall" },
  { value: "events" as const, label: "Events", count: day.value.blocked + day.value.would_block + day.value.flagged || undefined },
]);

/** An address sent here from the traffic, to be refused. */
watch(
  () => [route.query.deny, from.data.value] as const,
  ([address, read]) => {
    if (typeof address !== "string" || !read) return;
    if (!addressProblem(address)) draft.edit((rules) => denyAddress(rules, address));
    void router.replace({ query: { ...route.query, deny: undefined } });
  },
  { immediate: true },
);

const refresh = [data("shield"), data("waf-events"), data("waf-top")];
const apply = (): Promise<boolean> =>
  run(`shield/${name}`, (api) => api.put(path("shield"), { rules: toSend(draft.value.value, parts.value) }), {
    label: `Apply the protection of ${name}`,
    done: "Applied",
    refresh,
    after: draft.discard,
  });
const harden = (): Promise<boolean> =>
  run(`shield/${name}`, (api) => api.post(path("shield", "harden")), { label: `Protect ${name}`, done: `${name} has a sensible start`, refresh });
const turnOff = (): Promise<boolean> =>
  run(`shield/${name}`, (api) => api.delete(path("shield")), {
    label: `Take the protection off ${name}`,
    done: "Protection is off",
    refresh,
    after: draft.discard,
    confirm: {
      title: `Take the protection off ${name}?`,
      body: "Its rate limits, address rules, blocked paths and bots are deleted, and its firewall is turned off. The rules you turned off in the firewall are kept.",
      action: "Take it off",
      icon: ShieldOff,
    },
  });

function refuse(address: string): void {
  draft.edit((rules) => denyAddress(rules, address));
  tab.value = "rules";
}
</script>

<template>
  <Remote v-slot="{ data: read }" :from="from" what="Shield" height="420px">
    <div v-if="bare" class="flex flex-wrap items-center gap-x-6 gap-y-3 border border-foreground/20 bg-card p-5">
      <ShieldCheck class="size-6 shrink-0 text-brand" aria-hidden="true" />
      <div class="min-w-64 flex-1">
        <p class="font-display text-[15px] font-semibold">Nothing protects this app yet</p>
        <p class="mt-0.5 max-w-[62ch] text-[13px] leading-relaxed text-muted-foreground">A start in one step: limits on its login forms, scanners refused, and the firewall detecting only, if its engine is installed. A visitor notices nothing, and all of it can be changed.</p>
      </div>
      <Button variant="outline" :disabled="busy" @click="harden"><Spinner v-if="busy" class="size-4" />Protect this app</Button>
    </div>

    <Figures v-else>
      <Figure label="Blocked" :value="number(day.blocked)" note="by the firewall in 24 hours" />
      <Figure label="Would block" :value="number(day.would_block)" note="seen while only detecting" :tone="day.would_block ? 'warn' : undefined" />
      <Figure label="Flagged" :value="number(day.flagged)" note="suspicious, let through" />
      <Figure label="Rules" :value="number(countRules(source))" note="applied before the app runs" />
    </Figures>

    <div class="flex items-center border-b">
      <PageTabs v-model="tab" class="-mb-px flex-1 border-b-0 !px-0" :tabs="tabs" label="Parts of Shield" />
      <RowMenu v-if="read.active || source.waf.mode !== 'off'" name="Shield" :busy="busy" :actions="[{ label: 'Add the usual protection', icon: ShieldCheck, run: harden }, { label: 'Take the protection off', icon: ShieldOff, danger: true, run: turnOff }]" />
    </div>

    <template v-if="tab === 'rules'">
      <RateLimits :rates="draft.value.value.rate" :max="read.limits?.rate ?? 40" @change="(change) => draft.edit((rules) => change(rules.rate))" />
      <Addresses :rules="draft.value.value.ip" :max="read.limits?.ip ?? 40" @change="(change) => draft.edit((rules) => change(rules.ip))" />
      <Refused :rules="draft.value.value" :lists="read.bot_lists ?? ['ai', 'seo', 'scanners', 'empty']" :max-paths="read.limits?.block ?? 100" :max-bots="read.limits?.bots ?? 50" @change="draft.edit" />
    </template>
    <template v-else-if="tab === 'firewall'">
      <Firewall :waf="draft.value.value.waf" :live="read.waf ?? {}" :max-exclusions="read.limits?.exclusions ?? 100" :max-skip="read.limits?.skip ?? 40" @change="draft.edit" />
      <TryRequest :usable="!!read.waf?.installed && !!read.waf.running && read.waf.mode !== 'off'" />
    </template>
    <Events v-else :rules="draft.value.value" @exclude="(rule, at) => draft.edit((rules) => excludeRule(rules, rule, at))" @deny="refuse" />

    <SaveBar :count="parts.length" :what="parts.map((part) => PARTS[part]).join(', ')" :problem="rulesProblem(draft.value.value)" :busy="busy" action="Apply" @save="apply" @discard="draft.discard" />
  </Remote>
</template>
