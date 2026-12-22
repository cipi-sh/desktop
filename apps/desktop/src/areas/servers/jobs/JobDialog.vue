<script setup lang="ts">
import { computed, shallowRef, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Spinner from "@/components/ui/Spinner.vue";

import Status, { type Tone } from "../ui/Status.vue";
import Terminal from "../ui/Terminal.vue";
import { useServers } from "../useServers";
import Elapsed from "./Elapsed.vue";
import JobReport from "./JobReport.vue";
import { useJobs, type Job } from "./useJobs";

/** The window of a job: what it prints while it runs, and what it leaves.
 *  Closing it does not stop the job. */
const jobs = useJobs();
const { byId } = useServers();

const last = shallowRef<Job | null>(null);
watch(
  jobs.opened,
  (job) => {
    if (job) last.value = job;
  },
  { immediate: true },
);

const state = computed<{ tone: Tone; word: string }>(() => {
  const job = last.value;
  if (job?.state === "running") return { tone: "ok", word: job.waiting ? "Waiting for the server to answer again" : "Running" };
  if (job?.state === "done") return { tone: "ok", word: "Finished" };
  if (job?.outcome?.published) return { tone: "warn", word: "Live, with a warning" };
  return job?.state === "lost" ? { tone: "warn", word: "Lost sight of it" } : { tone: "bad", word: "Failed" };
});
const running = computed(() => last.value?.state === "running");
</script>

<template>
  <DialogFrame v-if="last" :open="jobs.opened.value !== null" :title="last.label" width="xl" @update:open="(open) => !open && jobs.close()">
    <div class="space-y-4">
      <div class="flex items-center gap-4 text-[13px] text-muted-foreground" data-testid="job-state">
        <Status :tone="state.tone" :busy="running">{{ state.word }}</Status>
        <Elapsed :from="last.startedAt" :to="last.endedAt" />
        <span class="ml-auto truncate">{{ byId(last.server)?.name }}</span>
      </div>
      <JobReport v-if="last.outcome" :key="last.key" :outcome="last.outcome" :result="last.result" :server="byId(last.server)" @leave="jobs.close()" />
      <div v-if="running && !last.output" class="terminal flex items-center gap-3 border border-[#232d27] px-4 py-6 text-[#9AA69E]">
        <Spinner class="size-4" /> Waiting for the first line. Some jobs print only when they end.
      </div>
      <Terminal v-else-if="last.output" :lines="last.output" :title="`job ${last.id}`" height="min(26rem, 46vh)" file="cipi-job.log" follow />
    </div>
    <template #footer-start><span v-if="running">You can close this: the job goes on, and the app tells you how it ends.</span></template>
    <template #footer>
      <Button variant="outline" @click="jobs.close()">{{ running ? "Keep working" : "Close" }}</Button>
    </template>
  </DialogFrame>
</template>
