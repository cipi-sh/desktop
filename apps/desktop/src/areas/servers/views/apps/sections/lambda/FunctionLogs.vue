<script setup lang="ts">
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import LogViewer from "../../../../ui/LogViewer.vue";
import { useServer } from "../../../../useServer";
import { useApp } from "../../useApp";
import { useStored } from "../../../../useStored";
import type { Lambda } from "./read";

/** What the function wrote, as CloudWatch has it. */
const props = defineProps<{ live: Lambda }>();
const { name, path } = useApp();
const { api } = useServer();
const since = useStored("lambda.since", "1h");
const which = useStored("lambda.function", "web");
const SINCE = [
  { value: "15m", label: "Last 15 minutes" },
  { value: "1h", label: "Last hour" },
  { value: "6h", label: "Last 6 hours" },
  { value: "1d", label: "Last day" },
  { value: "7d", label: "Last week" },
];
const FUNCTIONS = [
  { value: "web", label: "Requests" },
  { value: "artisan", label: "Commands" },
];
const read = async (): Promise<string[]> => (await api.get<{ lines?: string[] }>(path("serverless", "logs"), { query: { since: since.value, function: which.value }, timeout: 90 })).lines ?? [];
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <SegmentedControl v-model="which" :options="FUNCTIONS" variant="plain" size="sm" aria-label="Which function" />
    <Select v-model="since" :options="SINCE" aria-label="Since when" class="h-8 w-40 text-[13px]" />
    <p class="min-w-0 flex-1 text-xs text-muted-foreground">Laravel's log, PHP's errors, and the time and memory of each request.</p>
  </div>
  <LogViewer :source="`${name}/lambda/${which}/${since}`" :title="props.live.functions?.[which === 'artisan' ? 'artisan' : 'web'] ?? 'lambda'" :read="read" :file="`${name}-lambda-${which}.log`" :every-ms="20000" :auto-follow="false" height="calc(100vh - 330px)" empty="The function wrote nothing in this time." />
</template>
