<script setup lang="ts">
import { X } from "lucide-vue-next";
import { computed } from "vue";

import Spinner from "@/components/ui/Spinner.vue";

import { useServers } from "../useServers";
import Elapsed from "./Elapsed.vue";
import { useJobs, type Job } from "./useJobs";

/** The running jobs, and those that failed until they are looked at, at the
 *  foot of the sidebar on every page of the area. */
const { jobs, open, clear } = useJobs();
const { byId } = useServers();
const shown = computed(() => (jobs.value as Job[]).filter((job) => job.state !== "done"));
</script>

<template>
  <div v-if="shown.length" data-testid="job-dock">
    <p class="eyebrow px-5 pb-1 pt-2">Jobs</p>
    <ul class="scrollbar-slim max-h-44 overflow-y-auto">
      <li v-for="job in shown" :key="job.key" class="group flex items-center">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-5 pr-2 text-left hover:bg-secondary focus-visible:outline-offset-[-2px]"
          @click="open(job.key)"
        >
          <Spinner v-if="job.state === 'running'" class="size-3.5 shrink-0" />
          <span v-else class="mx-[3px] size-2 shrink-0" :class="job.outcome?.published || job.state === 'lost' ? 'bg-warning' : 'bg-destructive'" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[12.5px] font-medium">{{ job.label }}</span>
            <span class="block truncate text-[11px] text-muted-foreground">
              {{ byId(job.server)?.name }} · <Elapsed v-if="job.state === 'running'" :from="job.startedAt" :to="null" /><template v-else>{{ job.outcome?.published ? "live, with a warning" : job.state }}</template>
            </span>
          </span>
        </button>
        <button
          v-if="job.state !== 'running'"
          type="button"
          class="mr-3 grid size-6 shrink-0 place-items-center text-faint hover:text-foreground"
          :aria-label="`Take ${job.label} off the list`"
          @click="clear(job.key)"
        >
          <X class="size-3.5" />
        </button>
      </li>
    </ul>
  </div>
</template>
