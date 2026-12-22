<script setup lang="ts">
import { ArrowDown, ArrowUp, CirclePause, CirclePlay, Pencil, RefreshCw, Trash2 } from "lucide-vue-next";
import { computed } from "vue";
import { RouterLink, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import { toastOnError } from "@/lib/toastActions";

import { pauseServer } from "../../api";
import { editingServer, removingServer } from "../../connections/dialogs";
import { sizeOf } from "../../lib/format";
import { serviceTone } from "../../lib/status";
import CopyText from "../../ui/CopyText.vue";
import Gauge from "../../ui/Gauge.vue";
import RowMenu, { type RowAction } from "../../ui/RowMenu.vue";
import Status, { type Tone } from "../../ui/Status.vue";
import type { FleetRow } from "../../useFleet";

const props = defineProps<{ row: FleetRow; /** Whether it can move, when the list is in the order one chose. */ up?: boolean; down?: boolean }>();
const emit = defineEmits<{ refresh: []; move: [by: -1 | 1] }>();

const router = useRouter();
const server = computed(() => props.row.server);
const status = computed(() => props.row.pulse.status);
const answers = computed(() => !server.value.paused && !props.row.pulse.error);
const state = computed((): { tone: Tone; word: string } => {
  if (server.value.paused) return { tone: "idle", word: "Paused" };
  if (props.row.pulse.error) return { tone: "bad", word: "Not answering" };
  if (!status.value) return { tone: "idle", word: "Asking" };
  const { problems } = props.row;
  if (!problems.length) return { tone: "ok", word: "Healthy" };
  return problems.some((p) => p.tone === "bad") ? { tone: "bad", word: "Needs you" } : { tone: "warn", word: "Worth a look" };
});
const memory = computed(() => (status.value ? sizeOf(status.value.memory.usedMb, status.value.memory.totalMb) : ""));
const disk = computed(() => (status.value?.disk.total ? `${status.value.disk.used} / ${status.value.disk.total}` : ""));
const up = computed(() => status.value?.services.filter((s) => serviceTone(s.state) === "ok").length ?? 0);
const total = computed(() => status.value?.services.filter((s) => serviceTone(s.state) !== "idle").length ?? 0);
const home = computed(() => `/servers/${server.value.id}`);

const pause = (paused: boolean): Promise<boolean> => toastOnError(paused ? "Could not pause the server" : "Could not resume the server", () => pauseServer(server.value.id, paused));
const actions = computed((): (RowAction | false)[] => [
  !server.value.paused && { label: "Check again", icon: RefreshCw, run: () => emit("refresh") },
  { label: "Edit connection", icon: Pencil, run: () => (editingServer.value = server.value) },
  server.value.paused ? { label: "Resume", icon: CirclePlay, run: () => void pause(false) } : { label: "Pause", icon: CirclePause, run: () => void pause(true) },
  !!props.up && { label: "Move up", icon: ArrowUp, run: () => emit("move", -1) },
  !!props.down && { label: "Move down", icon: ArrowDown, run: () => emit("move", 1) },
  { label: "Remove from the app", icon: Trash2, danger: true, run: () => (removingServer.value = server.value) },
]);
</script>

<template>
  <article class="relative border bg-card transition-colors hover:border-foreground/30" :class="server.paused ? 'opacity-70' : ''" :data-testid="`fleet-${server.name}`">
    <div class="flex items-center gap-x-6 gap-y-3 px-5 py-4">
      <div class="w-[230px] min-w-0 shrink-0">
        <div class="flex items-center gap-2">
          <RouterLink :to="home" class="truncate font-display text-[15px] font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-1 focus-visible:after:ring-ring">{{ server.name }}</RouterLink>
          <span v-if="server.production" class="shrink-0 border border-warning/40 px-1.5 text-[11px] leading-[18px] text-warning">Production</span>
        </div>
        <div class="relative z-[1] mt-0.5 w-fit max-w-full text-xs text-muted-foreground">
          <CopyText :value="status?.ip ?? server.ip ?? server.url.replace(/^https?:\/\//, '')" label="address" />
        </div>
        <Status class="mt-1.5" :tone="state.tone" :busy="row.pulse.reading && !status">{{ state.word }}</Status>
      </div>

      <template v-if="answers">
        <div class="grid min-w-0 flex-1 grid-cols-3 gap-5">
          <Gauge label="CPU" :percent="status?.cpu ?? null" detail="" />
          <Gauge label="Memory" :percent="status?.memory.percent ?? null" :detail="memory" :warn="85" :bad="95" />
          <Gauge label="Disk" :percent="status?.disk.percent ?? null" :detail="disk" :warn="80" />
        </div>
        <dl class="hidden w-[210px] shrink-0 grid-cols-[auto_1fr] gap-x-3 text-xs leading-5 xl:grid">
          <dt class="text-muted-foreground">Apps</dt>
          <dd class="font-mono">{{ status ? status.apps : "-" }}</dd>
          <dt class="text-muted-foreground">Services</dt>
          <dd class="font-mono" :class="up < total ? 'text-destructive' : ''">{{ status ? `${up} of ${total} running` : "-" }}</dd>
          <dt class="text-muted-foreground">Cipi</dt>
          <dd class="truncate font-mono" :class="row.behind ? 'text-warning' : ''" :title="row.behind ? `Another server already runs ${row.behind}` : undefined">
            {{ status?.cipi || server.cipi || "-" }}<template v-if="row.behind"> (behind)</template>
          </dd>
        </dl>
      </template>
      <p v-else class="min-w-0 flex-1 text-[13px] leading-relaxed" :class="server.paused ? 'text-muted-foreground' : 'text-destructive'">
        {{ server.paused ? "The app does not call it. Resume it to see how it is." : row.pulse.error }}
      </p>

      <div class="relative z-[1] flex shrink-0 items-center gap-1">
        <Button v-if="!answers && !server.paused" variant="outline" size="sm" :disabled="row.pulse.reading" @click="emit('refresh')">Check again</Button>
        <RowMenu :name="server.name" :actions="actions" />
      </div>
    </div>

    <ul v-if="row.problems.length" class="relative z-[1] flex flex-wrap gap-x-6 gap-y-1 border-t bg-muted/40 px-5 py-2">
      <li v-for="problem in row.problems.slice(0, 4)" :key="problem.text">
        <button type="button" class="underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" @click="router.push(`${home}/${problem.page}`)">
          <Status :tone="problem.tone">{{ problem.text }}</Status>
        </button>
      </li>
      <li v-if="row.problems.length > 4" class="text-[13px] text-muted-foreground">and {{ row.problems.length - 4 }} more</li>
    </ul>
  </article>
</template>
