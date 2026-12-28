<script setup lang="ts">
import { computed } from "vue";

import { SQUARE, type Tone } from "@/areas/servers/ui/Status.vue";

import { byUrgency, count, type Finding, type Verdict } from "../lib/findings";
import { counted } from "../lib/words";

/** The findings of a check: what to fix, with how, and what is fine folded
 *  away under a line. */
const props = defineProps<{ findings: Finding[]; open?: boolean }>();

const TONE: Record<Verdict, Tone> = { fail: "bad", warn: "warn", info: "idle", pass: "ok" };
const WORD: Record<Verdict, string> = { fail: "Fix", warn: "Improve", info: "Note", pass: "Fine" };

const sorted = computed(() => byUrgency(props.findings));
const loud = computed(() => sorted.value.filter((f) => f.verdict !== "pass"));
const fine = computed(() => sorted.value.filter((f) => f.verdict === "pass"));
const told = computed(() => counted(count(props.findings, "pass"), "check is", "checks are"));
</script>

<template>
  <ul class="divide-y">
    <li v-for="f in loud" :key="f.id" class="flex gap-3 px-5 py-3" :data-testid="`finding-${f.id}`" :data-verdict="f.verdict">
      <span class="mt-[7px] size-2 shrink-0" :class="SQUARE[TONE[f.verdict]]" aria-hidden="true" />
      <div class="min-w-0 flex-1 text-[13px] leading-relaxed">
        <p class="font-medium"><span class="sr-only">{{ WORD[f.verdict] }}: </span>{{ f.title }}</p>
        <p v-if="f.why" class="selectable text-muted-foreground">{{ f.why }}</p>
        <p v-if="f.fix" class="selectable">{{ f.fix }}</p>
        <ul v-if="f.examples?.length" class="mt-1 space-y-0.5">
          <li v-for="example in f.examples" :key="example" class="selectable break-all font-mono text-[12px] text-muted-foreground">{{ example }}</li>
        </ul>
      </div>
    </li>
    <li v-if="fine.length">
      <details :open="open || !loud.length">
        <summary class="cursor-pointer px-5 py-2.5 text-[13px] text-muted-foreground hover:text-foreground">{{ told }} fine</summary>
        <ul class="pb-3">
          <li v-for="f in fine" :key="f.id" class="flex gap-3 px-5 py-1 text-[13px]" :data-testid="`finding-${f.id}`" data-verdict="pass">
            <span class="mt-[7px] size-2 shrink-0" :class="SQUARE.ok" aria-hidden="true" />
            <span class="min-w-0">{{ f.title }} <span v-if="f.why" class="text-muted-foreground">{{ f.why }}</span></span>
          </li>
        </ul>
      </details>
    </li>
  </ul>
</template>
