<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Switch from "@/components/ui/Switch.vue";

import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { onlyInPhp, readPattern, run, type Found, type Search } from "../lib/regex";
import { counted, errorText } from "../lib/words";
import Editor from "../ui/Editor.vue";
import Output from "../ui/Output.vue";

const FLAGS = [
  { flag: "i", label: "Any case" },
  { flag: "m", label: "^ and $ at each line" },
  { flag: "s", label: ". takes new lines" },
  { flag: "u", label: "Unicode" },
] as const;

const USUAL = [
  { label: "E-mail", pattern: "[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+" },
  { label: "Address", pattern: "https?://[^\\s\"'<>]+" },
  { label: "Date", pattern: "(\\d{4})-(\\d{2})-(\\d{2})" },
  { label: "UUID", pattern: "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}" },
  { label: "Number", pattern: "-?\\d+(?:[.,]\\d+)?" },
  { label: "Blade variable", pattern: "\\{\\{\\s*(.+?)\\s*\\}\\}" },
] as const;

const pattern = kept("regex.pattern", "");
const flags = kept<string>("regex.flags", "u");
const text = kept("regex.text", "");
/** With nothing to put in their place, the matches are taken out. */
const replacing = kept("regex.replacing", false);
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
    what = { ...readPattern(pattern.value, flags.value), text: text.value, replacement: replacing.value ? replacement.value : null };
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

watch([pattern, flags, text, replacing, replacement], () => {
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

/** A pattern as PHP writes it, or else the text to try the pattern on. */
function take(given: string): void {
  const clean = given.trim();
  if (!/^([/#~%!]).+\1[a-zA-Z]*$/.test(clean)) {
    if (pattern.value) text.value = given;
    else pattern.value = clean;
    return;
  }
  try {
    const read = readPattern(clean, "");
    pattern.value = read.pattern;
    // What the pattern says it wants, and Unicode, which never harms.
    flags.value = [...new Set([...read.flags, "u"])].join("");
  } catch {
    // The field says which modifier is not here.
    pattern.value = clean;
  }
}

function example(): void {
  pattern.value = "(?<user>[\\w.+-]+)@(?<host>[\\w.-]+)";
  flags.value = "iu";
  text.value = "Ada <ada@example.com> wrote to sales@shop.example.com\nand nobody answered.";
  replacing.value = true;
  replacement.value = "$1 at $2";
}

function clear(): void {
  pattern.value = text.value = replacement.value = "";
  replacing.value = false;
}

useTool("regex", { take, example, clear, empty: () => !pattern.value && !text.value && !replacement.value });
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-3">
      <Field v-slot="{ id }" label="Pattern" :error="problem" hint="As it is, or as PHP writes it: /\d+/i. It runs with the rules of JavaScript, which are nearly those of preg_match."><Input :id="id" v-model="pattern" class="h-11 bg-card font-mono text-[15px]" autofocus placeholder="(\w+)@(\w+), or /\d+/i" /></Field>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="Usual patterns">
          <button v-for="u in USUAL" :key="u.label" type="button" class="h-7 border px-2.5 text-[12.5px] transition-colors hover:border-brand/60 hover:bg-selected" :class="pattern === u.pattern ? 'border-brand/60 bg-selected' : 'bg-card'" :title="u.pattern" @click="pattern = u.pattern">{{ u.label }}</button>
        </div>
        <div class="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
          <label v-for="f in FLAGS" :key="f.flag" class="flex items-center gap-2"><Switch :model-value="flags.includes(f.flag)" :aria-label="f.label" @update:model-value="(on: boolean) => toggle(f.flag, on)" /> {{ f.label }} <code class="font-mono text-xs text-faint">{{ f.flag }}</code></label>
        </div>
      </div>
    </div>
    <InfoBanner v-if="php" variant="warning">{{ php }}: PHP has it and JavaScript does not. Try it with Tinker, from the menu of a site.</InfoBanner>
    <div class="grid gap-5 lg:grid-cols-2">
      <div class="flex min-w-0 flex-col gap-4">
        <Editor v-model="text" label="Text" class="flex-auto" placeholder="Paste the text to look in" />
        <div>
          <label class="flex items-center gap-2 text-[13px] font-medium"><Switch v-model="replacing" aria-label="Replace the matches" /> Replace the matches</label>
          <Field v-if="replacing" v-slot="{ id }" label="With" hint="$1 or \1 is the first group, $0 the whole match. Leave it empty to take them out." class="mt-3"><Input :id="id" v-model="replacement" class="bg-card font-mono text-[13px]" /></Field>
        </div>
      </div>
      <div class="min-w-0 space-y-4">
        <div>
          <p class="mb-1.5 flex h-6 items-center text-[13px] font-medium" data-testid="how-many">{{ !found || !text ? "Matches" : found.matches.length ? `${counted(found.matches.length, "match", "matches")}${found.more ? ", and more" : ""}` : "No match" }}</p>
          <p v-if="found && text" class="selectable max-h-72 min-h-24 overflow-auto whitespace-pre-wrap break-words border bg-card px-3 py-2 font-mono text-[12.5px] leading-relaxed" data-testid="hits"><template v-for="(p, i) in pieces" :key="i"><mark v-if="p.hit" class="bg-selected text-foreground outline outline-1 outline-live">{{ p.text }}</mark><template v-else>{{ p.text }}</template></template></p>
          <p v-else class="min-h-24 border border-dashed border-input px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">{{ pattern ? "Write a text on the left, and what the pattern finds is marked here." : "Write a pattern and a text, and what it finds is marked here." }}</p>
        </div>
        <Section v-if="withGroups.length" title="Groups" flush>
          <ul class="max-h-60 divide-y overflow-y-auto">
            <li v-for="(m, i) in withGroups" :key="i" class="flex flex-wrap gap-x-5 gap-y-1 px-4 py-2 font-mono text-[12.5px]"><span class="text-faint">{{ i + 1 }}</span><span v-for="(g, k) in m.groups" :key="k"><span class="text-muted-foreground">{{ g.name }}</span> {{ g.text ?? "nothing" }}</span></li>
          </ul>
        </Section>
        <Output v-if="found && found.replaced !== null && text" label="After replacing" :value="found.replaced" placeholder="Nothing is left." />
      </div>
    </div>
  </div>
</template>
