<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import AsyncState from "@/components/ui/AsyncState.vue";
import type { IpcError } from "@/ipc/client";
import { humaniseBytes } from "@/lib/utils";

import { redisInfo } from "../api";
import type { Workspace } from "../workspace";
import { lifetime } from "./store";

/** What the server says about itself: the few numbers one looks for, then all
 *  the rest. */
const props = defineProps<{ ws: Workspace }>();

const info = ref<[string, [string, string][]][] | null>(null);
const error = ref<string | null>(null);
const search = ref("");
async function load(): Promise<void> {
  error.value = null;
  try {
    info.value = await redisInfo(props.ws.id);
  } catch (e) {
    error.value = (e as IpcError).message;
  }
}
onMounted(load);
defineExpose({ refresh: load });

const all = computed(() => new Map((info.value ?? []).flatMap(([, pairs]) => pairs)));
const number = (name: string): number | null => (all.value.has(name) ? Number(all.value.get(name)) : null);
const facts = computed(() => {
  const hits = number("keyspace_hits") ?? 0;
  const looked = hits + (number("keyspace_misses") ?? 0);
  const most = number("maxmemory") ?? 0;
  const uptime = number("uptime_in_seconds");
  const used = number("used_memory");
  return [
    ["Memory", used === null ? "" : `${humaniseBytes(used)}${most ? ` of ${humaniseBytes(most)}` : ""}`],
    ["Clients", all.value.get("connected_clients") ?? ""],
    ["Commands a second", all.value.get("instantaneous_ops_per_sec") ?? ""],
    ["Keys found", looked ? `${Math.round((hits / looked) * 100)}%` : "no reads yet"],
    ["Evicted keys", number("evicted_keys")?.toLocaleString("en-US") ?? ""],
    ["Running for", uptime === null ? "" : lifetime(uptime * 1000)],
  ].filter(([, v]) => v !== "") as [string, string][];
});
const sections = computed(() => {
  const words = search.value.trim().toLowerCase();
  return (info.value ?? [])
    .map(([name, pairs]) => [name, pairs.filter(([k, v]) => !words || k.toLowerCase().includes(words) || v.toLowerCase().includes(words))] as const)
    .filter(([, pairs]) => pairs.length);
});
</script>

<template>
  <div class="h-full overflow-y-auto bg-card px-5 py-5" data-testid="redis-info">
    <AsyncState :loading="!info && !error" :error="error" @retry="load">
      <dl class="grid grid-cols-3 border">
        <div v-for="([label, value], i) in facts" :key="label" :class="['px-4 py-3', i % 3 !== 2 && 'border-r', i < 3 && 'border-b']">
          <dt class="text-xs text-muted-foreground">{{ label }}</dt>
          <dd class="selectable mt-1 truncate font-mono text-[15px] font-semibold" :title="value">{{ value }}</dd>
        </div>
      </dl>
      <input
        v-model="search"
        class="mt-6 h-8 w-[260px] border border-input bg-card px-2.5 text-[13px] outline-none placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring"
        placeholder="Find in the details"
        aria-label="Find in the details"
      />
      <section v-for="[name, pairs] in sections" :key="name" class="mt-5">
        <h3 class="mb-2 font-display text-[15px] font-semibold">{{ name }}</h3>
        <dl class="border font-mono text-[12px]">
          <div v-for="[k, v] in pairs" :key="k" class="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-4 border-b border-border/60 px-3 py-1.5 last:border-b-0">
            <dt class="truncate text-muted-foreground" :title="k">{{ k }}</dt>
            <dd class="selectable break-all">{{ v }}</dd>
          </div>
        </dl>
      </section>
      <p v-if="info && !sections.length" class="mt-6 text-[13px] text-muted-foreground">Nothing has “{{ search }}” in it.</p>
    </AsyncState>
  </div>
</template>
