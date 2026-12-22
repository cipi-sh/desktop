<script setup lang="ts">
import { Play, Plus, TriangleAlert, X } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import Elapsed from "../../../jobs/Elapsed.vue";
import { useJobs, type Job } from "../../../jobs/useJobs";
import Status, { type Tone } from "../../../ui/Status.vue";
import Terminal from "../../../ui/Terminal.vue";
import { useActions, useServer } from "../../../useServer";
import { isProduction } from "../app";
import { useApp } from "../useApp";
import { useStored } from "../../../useStored";
import { clean, commandProblem, EXAMPLES, isRisky, MAX_PRESETS, PRESETS, type Kind } from "./presets";
import { runsOf } from "./runs";

/** A line to type a command in, the usual ones a click away, and what it
 *  printed below: the job goes on when one leaves the page. */
const props = defineProps<{ kind: Kind; prefix: string; allowed?: readonly string[] }>();
const { id } = useServer();
const { app, name, path } = useApp();
const { run, isBusy } = useActions();
const { jobs } = useJobs();

const route = props.kind === "artisan" ? "artisan" : "run";
const typed = ref("");
const input = ref<HTMLInputElement | null>(null);
const command = computed(() => clean(props.kind, typed.value));
const wrong = computed(() => commandProblem(props.kind, command.value, props.allowed));
const refused = ref<string | null>(null);
const past = runsOf(`${id}/${name}/${route}`);
const runs = computed(() => past.value.flatMap(({ key, command }) => jobs.value.filter((job) => job.key === key).map((job) => ({ command, job: job as Job }))));
const chosen = ref<string | null>(null);
const shown = computed(() => runs.value.find(({ job }) => job.key === chosen.value) ?? runs.value[0] ?? null);
const STATES: Record<Job["state"], { tone: Tone; word: string }> = { running: { tone: "ok", word: "Running" }, done: { tone: "ok", word: "Done" }, failed: { tone: "bad", word: "Failed" }, lost: { tone: "warn", word: "Lost sight of it" } };

async function start(): Promise<void> {
  const line = command.value;
  if (!line || wrong.value) return;
  refused.value = null;
  const errors = { message: refused, fields: ref({}), set: (error: { message: string }) => void (refused.value = error.message), clear: () => void (refused.value = null) };
  await run(`${route}/${name}`, (api) => api.post(path(route), { command: line }), {
    label: `${props.kind === "artisan" ? "artisan " : ""}${line}`,
    confirm: isRisky(line) ? { title: `Run ${line.length > 40 ? "this command" : line} on ${name}?`, body: `It throws data away or takes the site down${isProduction(app.value) ? ", and this is a production app" : ""}. There is no undo.`, action: "Run it", icon: TriangleAlert } : undefined,
    form: errors,
    accepted: (reply) => {
      if (!reply.job_id) return;
      past.value = [{ key: `${id}:${reply.job_id}`, command: line }, ...past.value].slice(0, 12);
      chosen.value = null;
      typed.value = "";
      at = -1;
    },
  });
}
async function fill(line: string): Promise<void> {
  typed.value = line;
  refused.value = null;
  await nextTick();
  input.value?.focus();
}
/** The arrows go through what was run before, as in a shell. */
let at = -1;
function recall(by: number): void {
  const next = Math.min(past.value.length - 1, Math.max(-1, at + by));
  if (next === at) return;
  at = next;
  typed.value = past.value[at]?.command ?? "";
}

const own = useStored<string[] | null>(`presets.${props.kind}`, null);
const presets = computed(() => own.value ?? [...PRESETS[props.kind]]);
const editing = ref(false);
const draft = ref("");
const saveable = computed(() => clean(props.kind, draft.value));
const draftWrong = computed(() => (presets.value.includes(saveable.value) ? "It is in the list." : presets.value.length >= MAX_PRESETS ? `${MAX_PRESETS} commands at most.` : commandProblem(props.kind, saveable.value, props.allowed)));
function keep(): void {
  if (!saveable.value || draftWrong.value) return;
  own.value = [...presets.value, saveable.value];
  draft.value = "";
}
</script>

<template>
  <div class="space-y-4 [font-variant-ligatures:none]">
    <form @submit.prevent="start">
      <div class="terminal flex items-center gap-2.5 border border-[#232d27] py-1.5 pl-3.5 pr-1.5 focus-within:border-[#A3E635]">
        <span class="shrink-0 select-none font-mono text-[13px] text-[#A3E635]">{{ prefix }}</span>
        <input ref="input" v-model="typed" class="h-8 min-w-0 flex-1 bg-transparent font-mono text-[13px] text-[#E6EDE7] outline-none placeholder:text-[#7f8b83]" :placeholder="EXAMPLES[kind]" :aria-label="kind === 'artisan' ? 'Artisan command' : 'Command'" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="500" @keydown.up.prevent="recall(1)" @keydown.down.prevent="recall(-1)" />
        <button type="submit" class="inline-flex h-8 shrink-0 items-center gap-1.5 border border-white/20 px-3 text-xs font-medium text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#A3E635] disabled:opacity-40" :disabled="!command || !!wrong || isBusy(`${route}/${name}`)"><Spinner v-if="isBusy(`${route}/${name}`)" class="size-3.5" /><Play v-else class="size-3.5" />Run</button>
      </div>
      <p v-if="wrong || refused" class="mt-1.5 text-xs text-destructive" role="alert">{{ wrong || refused }}</p>
    </form>

    <div>
      <div class="flex flex-wrap items-center gap-1.5">
        <template v-for="preset in presets" :key="preset">
          <span v-if="editing" class="inline-flex h-7 items-center gap-1 border bg-muted pl-2.5 font-mono text-xs">{{ preset }}<button type="button" class="grid h-full w-6 place-items-center text-muted-foreground hover:text-destructive" :aria-label="`Take ${preset} off the list`" @click="own = presets.filter((other) => other !== preset)"><X class="size-3" /></button></span>
          <button v-else type="button" class="inline-flex h-7 items-center border px-2.5 font-mono text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" @click="fill(preset)">{{ preset }}</button>
        </template>
        <span v-if="presets.length === 0 && !editing" class="text-[13px] text-muted-foreground">No commands in the list.</span>
        <Button variant="ghost" size="sm" class="h-7 px-2 text-xs" @click="editing = !editing">{{ editing ? "Done" : "Change the list" }}</Button>
      </div>
      <form v-if="editing" class="mt-3 flex items-start gap-2" @submit.prevent="keep">
        <div class="min-w-0 flex-1"><Input v-model="draft" class="h-8 font-mono text-[12.5px]" :placeholder="EXAMPLES[kind]" aria-label="A command for the list" autocomplete="off" spellcheck="false" maxlength="200" /><p v-if="saveable && draftWrong" class="mt-1 text-xs text-destructive">{{ draftWrong }}</p></div>
        <Button type="submit" variant="outline" size="sm" :disabled="!saveable || !!draftWrong"><Plus /> Add</Button>
        <Button v-if="own" variant="ghost" size="sm" @click="own = null">Back to the usual ones</Button>
      </form>
    </div>

    <div v-if="shown" class="space-y-2">
      <div class="flex items-center gap-4 text-[13px]">
        <Status :tone="STATES[shown.job.state].tone" :busy="shown.job.state === 'running'">{{ STATES[shown.job.state].word }}</Status>
        <Elapsed class="text-xs text-muted-foreground" :from="shown.job.startedAt" :to="shown.job.endedAt" />
        <span v-if="shown.job.state === 'failed' && shown.job.outcome?.error" class="min-w-0 truncate text-xs text-destructive" :title="shown.job.outcome.error">{{ shown.job.outcome.error }}</span>
      </div>
      <Terminal :lines="shown.job.output" :title="`${prefix} ${shown.command}`" height="26rem" :empty="shown.job.state === 'running' ? 'Waiting for the first line.' : 'It printed nothing.'" file="output.txt" follow />
      <div v-if="runs.length > 1" class="flex flex-wrap items-center gap-1.5 pt-1">
        <span class="mr-1 text-xs text-muted-foreground">Before</span>
        <button v-for="{ command: line, job } in runs" :key="job.key" type="button" class="inline-flex h-7 max-w-[260px] items-center gap-2 border px-2.5 font-mono text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" :class="job.key === shown.job.key ? 'bg-selected' : 'text-muted-foreground hover:text-foreground'" @click="chosen = job.key"><span class="size-1.5 shrink-0" :class="job.state === 'failed' ? 'bg-destructive' : 'bg-live'" /><span class="truncate">{{ line }}</span></button>
      </div>
    </div>
  </div>
</template>
