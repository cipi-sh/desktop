<script setup lang="ts">
import { Plus, Trash2 } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import Choices from "../../../../ui/Choices.vue";
import Field from "../../../../ui/Field.vue";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import TagInput from "../../../../ui/TagInput.vue";
import ServerLink from "../parts/ServerLink.vue";
import { exclusionProblem, pathProblem, type Exclusion, type Rules, type Waf, type WafMode, type WafState } from "./rules";

/** The web application firewall: what it does with an attack, how hard it looks, and what it leaves alone. */
const props = defineProps<{ waf: Waf; live: WafState & { mode?: WafMode }; maxExclusions: number; maxSkip: number }>();
const emit = defineEmits<{ change: [(rules: Rules) => void] }>();

const MODES: { value: WafMode; label: string; hint: string }[] = [
  { value: "off", label: "Off", hint: "Requests are not read." },
  { value: "detect", label: "Detect only", hint: "Nothing is stopped. What would have been is listed under Events. Start here for a few days." },
  { value: "block", label: "Block", hint: "A request that scores as an attack gets a 403." },
];
const LEVELS = ["1, fits almost every site", "2, stricter", "3, strict", "4, flags much that is innocent"].map((label, i) => ({ value: String(i + 1), label }));
const PRESETS = [
  { value: "", label: "None" },
  { value: "wordpress", label: "WordPress" },
];
const STATES = { off: ["idle", "Off"], detect: ["warn", "Detecting only"], block: ["ok", "Blocking"] } as const;

const state = computed(() => (!props.live.installed ? (["idle", "Engine not installed"] as const) : props.live.running ? STATES[props.live.mode ?? "off"] : (["bad", "Engine stopped"] as const)));
const thresholdWrong = computed(() => !(props.waf.threshold >= 1 && props.waf.threshold <= 100));
const set = (patch: Partial<Waf>): void => emit("change", (rules) => void Object.assign(rules.waf, patch));
const setExclusion = (i: number, patch: Partial<Exclusion>): void => emit("change", (rules) => void Object.assign(rules.waf.exclusions[i], patch));
</script>

<template>
  <Section title="Web application firewall" description="Reads every request before the app does and scores it for signs of an attack: SQL injection, cross-site scripting, path traversal, commands.">
    <template #actions><Status :tone="state[0]">{{ state[1] }}</Status></template>
    <div class="space-y-5">
      <InfoBanner v-if="!live.installed" variant="info">The engine is not on this server yet. <ServerLink to="protection">Install it once for the server</ServerLink>. What you choose here is kept, and starts with it.</InfoBanner>
      <InfoBanner v-else-if="!live.running" variant="destructive">
        The engine is not running. {{ live.failure === "closed" ? "This server refuses what it cannot check, so the app answers 503." : "Requests go through unread." }}
        <ServerLink to="protection">Restart it</ServerLink>
      </InfoBanner>

      <Choices :model-value="waf.mode" label="What it does with an attack" :options="MODES" @update:model-value="set({ mode: $event })" />

      <div class="grid gap-4 md:grid-cols-3">
        <Field v-slot="{ id }" label="How hard it looks" hint="Each level catches more and errs more.">
          <Select :id="id" :model-value="String(waf.paranoia)" :options="LEVELS" class="h-9 w-full text-[13px]" @update:model-value="set({ paranoia: Number($event) })" />
        </Field>
        <Field v-slot="{ id, invalid }" label="Score that stops a request" :error="thresholdWrong ? 'A number from 1 to 100.' : null" hint="One critical sign counts 5.">
          <Input :id="id" :model-value="waf.threshold ? String(waf.threshold) : ''" :aria-invalid="invalid" inputmode="numeric" @update:model-value="set({ threshold: Number($event) || 0 })" />
        </Field>
        <Field v-slot="{ id }" label="Known exceptions" hint="For an app the rules are known to misread.">
          <Select :id="id" :model-value="waf.preset" :options="PRESETS" class="h-9 w-full text-[13px]" @update:model-value="set({ preset: $event })" />
        </Field>
      </div>

      <Field v-slot="{ id }" label="Paths it does not read" :hint="`A webhook with a signed body, or a large upload. ${live.always_skipped?.length ? `Never read on any app: ${live.always_skipped.join(', ')}.` : ''}`">
        <TagInput :id="id" :model-value="waf.skip" label="Paths it does not read" placeholder="/webhooks/stripe" :check="pathProblem" :max="maxSkip" @update:model-value="set({ skip: $event })" />
      </Field>

      <div>
        <div class="mb-1.5 flex items-center gap-3">
          <p class="flex-1 text-[13px] font-medium">Rules turned off</p>
          <Button variant="outline" size="sm" :disabled="waf.exclusions.length >= maxExclusions" @click="emit('change', (rules) => void rules.waf.exclusions.push({ rule: '' }))"><Plus /> Add</Button>
        </div>
        <ul v-if="waf.exclusions.length" class="divide-y border">
          <li v-for="(e, i) in waf.exclusions" :key="i" class="flex flex-wrap items-center gap-2 px-3 py-2">
            <Input :model-value="String(e.rule)" class="h-8 w-24 font-mono text-[12.5px]" :class="e.rule && exclusionProblem({ rule: e.rule }) ? 'border-destructive' : ''" inputmode="numeric" placeholder="942100" aria-label="Rule" @update:model-value="setExclusion(i, { rule: $event.trim() })" />
            <span class="text-xs text-muted-foreground">under</span>
            <Input :model-value="e.path ?? ''" class="h-8 min-w-32 flex-1 font-mono text-[12.5px]" :class="e.path && pathProblem(e.path) ? 'border-destructive' : ''" placeholder="every path" aria-label="Path" spellcheck="false" @update:model-value="setExclusion(i, { path: $event.trim() })" />
            <span class="text-xs text-muted-foreground">in the field</span>
            <Input :model-value="e.param ?? ''" class="h-8 w-32 font-mono text-[12.5px]" placeholder="any" aria-label="Field" spellcheck="false" @update:model-value="setExclusion(i, { param: $event.trim() })" />
            <Button variant="ghost" size="icon" class="size-8 text-muted-foreground hover:text-destructive" :aria-label="`Turn rule ${e.rule} on again`" @click="emit('change', (rules) => void rules.waf.exclusions.splice(i, 1))"><Trash2 /></Button>
          </li>
        </ul>
        <p v-else class="text-[13px] text-muted-foreground">None. When one fires on what is not an attack, turn it off for that path from the event.</p>
      </div>
    </div>
  </Section>
</template>
