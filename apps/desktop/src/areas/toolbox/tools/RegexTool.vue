<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Switch from "@/components/ui/Switch.vue";

import { kept } from "../lib/kept";
import { onlyInPhp, readPattern, run, type Found, type Search } from "../lib/regex";
import { counted, errorText } from "../lib/words";
import Output from "../ui/Output.vue";

const FLAGS = [
  { flag: "i", label: "Any case" },
  { flag: "m", label: "^ and $ at each line" },
  { flag: "s", label: ". takes new lines" },
  { flag: "u", label: "Unicode" },
] as const;

const pattern = kept("regex.pattern", "");
const flags = kept<string>("regex.flags", "u");
const text = kept("regex.text", "");
const replacement = kept("regex.replacement", "");
const found = ref<Found | null>(null);
const problem = ref<string | null>(null);
const php = computed(() => onlyInPhp(pattern.value));

let worker: Worker | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let wait: ReturnType<typeof setTimeout> | undefined;

function stop(): void {
  worker?.terminate();
  worker = null;
  clearTimeout(timer);
}

/** Each search is a new worker: one that does not end is thrown away. */
function search(): void {
  stop();
  if (!pattern.value) {
    found.value = null;
    problem.value = null;
    return;
  }
  let what: Search;
  try {
    what = { ...readPattern(pattern.value, flags.value), text: text.value, replacement: replacement.value || null };
  } catch (error) {
    found.value = null;
    problem.value = errorText(error);
    return;
  }
  const show = (answer: { found?: Found; problem?: string }): void => {
    found.value = answer.found ?? null;
    problem.value = answer.problem ? answer.problem.replace(/^Invalid regular expression:\s*/, "The pattern is not right: ") : null;
  };
  if (typeof Worker === "undefined") {
    try {
      show({ found: run(what) });
    } catch (error) {
      show({ problem: errorText(error) });
    }
    return;
  }
  worker = new Worker(new URL("../lib/regex.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<{ found?: Found; problem?: string }>) => {
    show(event.data);
    stop();
  };
  worker.onerror = () => {
    show({ problem: "The pattern could not be tried." });
    stop();
  };
  timer = setTimeout(() => {
    stop();
    show({ problem: "It takes too long: the pattern tries the same characters again and again. Look for a repetition inside a repetition, such as (a+)+." });
  }, 2000);
  worker.postMessage(what);
}

watch([pattern, flags, text, replacement], () => {
  clearTimeout(wait);
  wait = setTimeout(search, 120);
}, { immediate: true });
onUnmounted(() => {
  clearTimeout(wait);
  stop();
});

const toggle = (flag: string, on: boolean): void => void (flags.value = on ? flags.value + flag : flags.value.replace(flag, ""));

/** The text, cut where the matches are. */
const pieces = computed(() => {
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const m of found.value?.matches ?? []) {
    if (m.at > at) out.push({ text: text.value.slice(at, m.at), hit: false });
    if (m.text) out.push({ text: m.text, hit: true });
    at = m.at + m.text.length;
  }
  if (at < text.value.length) out.push({ text: text.value.slice(at), hit: false });
  return out;
});
const withGroups = computed(() => (found.value?.matches ?? []).filter((m) => m.groups.length).slice(0, 50));
</script>

<template>
  <div class="space-y-5">
    <Field v-slot="{ id }" label="Pattern" :error="problem" hint="As it is, or as PHP writes it: /\d+/i. It runs with the rules of JavaScript, which are nearly those of preg_match."><Input :id="id" v-model="pattern" class="bg-card font-mono text-[14px]" autofocus placeholder="(\w+)@(\w+)" /></Field>
    <InfoBanner v-if="php" variant="warning">{{ php }}: PHP has it and JavaScript does not. Try it with Tinker, from the menu of a site.</InfoBanner>
    <div class="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
      <label v-for="f in FLAGS" :key="f.flag" class="flex items-center gap-2"><Switch :model-value="flags.includes(f.flag)" :aria-label="f.label" @update:model-value="(on: boolean) => toggle(f.flag, on)" /> {{ f.label }} <code class="font-mono text-xs text-faint">{{ f.flag }}</code></label>
    </div>
    <Field v-slot="{ id }" label="Text"><TextArea :id="id" class="bg-card" v-model="text" mono :rows="6" /></Field>
    <Field v-slot="{ id }" label="Replace with" optional hint="$1 or \1 is the first group."><Input :id="id" v-model="replacement" class="bg-card font-mono text-[13px]" /></Field>
    <template v-if="found">
      <Section :title="found.matches.length ? `${counted(found.matches.length, 'match', 'matches')}${found.more ? ', and more' : ''}` : 'No match'">
        <p v-if="text" class="selectable max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed" data-testid="hits"><template v-for="(p, i) in pieces" :key="i"><mark v-if="p.hit" class="bg-selected text-foreground outline outline-1 outline-live">{{ p.text }}</mark><template v-else>{{ p.text }}</template></template></p>
      </Section>
      <Section v-if="withGroups.length" title="Groups" flush>
        <ul class="divide-y">
          <li v-for="(m, i) in withGroups" :key="i" class="flex flex-wrap gap-x-5 gap-y-1 px-5 py-2 font-mono text-[12.5px]"><span class="text-faint">{{ i + 1 }}</span><span v-for="(g, k) in m.groups" :key="k"><span class="text-muted-foreground">{{ g.name }}</span> {{ g.text ?? "nothing" }}</span></li>
        </ul>
      </Section>
      <Output v-if="found.replaced !== null" label="After replacing" :value="found.replaced" />
    </template>
  </div>
</template>
