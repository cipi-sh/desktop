<script setup lang="ts">
import { ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine, FolderOpen, X } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Spinner from "@/components/ui/Spinner.vue";
import { openPath } from "@/ipc/client";
import { cn } from "@/lib/utils";

import type { Job } from "./api";
import { jobTitle, outcomeText, progressShare, progressText, useJobs } from "./jobs";

/** The exports, imports and copies of this session. Hidden while there are
 *  none, so the header stays quiet. */
const { jobs, running, stop, forget } = useJobs();
const listed = computed(() => [...jobs.value].reverse());
const ICONS = { export: ArrowDownToLine, import: ArrowUpFromLine, copy: ArrowRightLeft };

function detail(job: Job): string {
  if (job.state === "running") return progressText(job) || "Starting";
  if (job.state === "stopped") return "Stopped";
  if (job.state === "failed") return `${job.failure?.line ? `Line ${job.failure.line.toLocaleString("en-US")}: ` : ""}${job.failure?.message ?? "Failed"}`;
  return outcomeText(job);
}
</script>

<template>
  <DropdownMenu v-if="jobs.length">
    <DropdownMenuTrigger as-child>
      <Button variant="ghost" class="h-8 gap-1.5 px-2.5 text-[13px]" data-testid="jobs">
        <Spinner v-if="running.length" class="!size-3.5" /><ArrowDownToLine v-else />
        <span v-if="running.length" class="font-mono text-xs">{{ running.length }}</span>
        <span class="sr-only">Exports and imports</span>
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-[380px] p-0">
      <p class="border-b px-3 py-2 text-[13px] font-semibold">Exports and imports</p>
      <ul class="max-h-[360px] overflow-y-auto">
        <li v-for="job in listed" :key="job.id" class="border-b px-3 py-2.5 last:border-b-0">
          <div class="flex items-start gap-2.5">
            <component :is="ICONS[job.kind]" :class="cn('mt-0.5 size-3.5 shrink-0', job.state === 'failed' ? 'text-destructive' : 'text-faint')" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13px] font-medium">{{ jobTitle(job) }}</p>
              <p :class="cn('selectable mt-0.5 line-clamp-3 break-words text-xs', job.state === 'failed' ? 'text-destructive' : 'text-muted-foreground')">{{ detail(job) }}</p>
              <p class="mt-0.5 truncate text-[11px] text-faint">{{ job.connection_name }}</p>
            </div>
            <Button v-if="job.state === 'running'" variant="ghost" class="h-6 px-2 text-[12px]" @click="stop(job.id)">Stop</Button>
            <template v-else>
              <Button v-if="job.path && job.state === 'done'" variant="ghost" class="size-6 p-0" title="Show the file" aria-label="Show the file" @click="openPath(job.path)">
                <FolderOpen class="!size-3.5" />
              </Button>
              <Button variant="ghost" class="size-6 p-0" title="Remove from the list" aria-label="Remove from the list" @click="forget(job.id)"><X class="!size-3.5" /></Button>
            </template>
          </div>
          <div v-if="job.state === 'running'" class="ml-6 mt-2 h-1 bg-muted">
            <div :class="cn('h-full bg-live', progressShare(job) === null && 'w-1/4 animate-pulse')" :style="progressShare(job) === null ? {} : { width: `${progressShare(job)! * 100}%` }" />
          </div>
        </li>
      </ul>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
