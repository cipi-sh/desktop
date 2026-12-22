<script setup lang="ts">
import { ChevronLeft, ChevronRight } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import { num } from "../../../lib/format";
import LogViewer from "../../../ui/LogViewer.vue";
import { useServer } from "../../../useServer";
import { appType } from "../app";
import { useApp } from "../useApp";
import { useStored } from "../../../useStored";
import { kinds, laravelFiles, linesOf, ownLog, shortName, whyMissing, type LogFile, type LogReply } from "./logs/logs";

const EVERY = "";
const LINES = ["200", "500", "1000"].map((value) => ({ value, label: `${value} lines` }));

const { name, app, path } = useApp();
const { api } = useServer();
const type = computed(() => appType(app.value));
const reply = ref<LogReply | null>(null);
const files = ref<LogFile[]>([]);
const options = computed(() => kinds(type.value, reply.value));
const own = computed(() => ownLog(type.value, reply.value));

const kind = ref(own.value);
const file = ref(EVERY);
const page = ref(1);
const amount = useStored("logs.lines", "200");

const several = computed(() => files.value.length > 1);
const choices = computed(() => [{ value: EVERY, label: "Every file" }, ...files.value.map((f) => ({ value: f.path, label: shortName(f.path) }))]);
const open = computed(() => files.value.find((f) => f.path === file.value) ?? (files.value.length === 1 ? files.value[0] : null));
const pages = computed(() => (open.value ? (num(open.value.total_pages) ?? 1) : Math.max(1, ...files.value.map((f) => num(f.total_pages) ?? 1))));
const source = computed(() => [kind.value, file.value, amount.value, page.value].join("|"));
const title = computed(() => open.value?.path ?? (several.value ? `${files.value.length} files` : options.value.find((o) => o.value === kind.value)?.label));
const empty = computed(() => (files.value.length ? (page.value > 1 ? "Nothing this far back." : `The file is there, and empty: ${open.value?.path ?? "nothing was written since the last rotation"}.`) : whyMissing(kind.value, name, own.value)));

async function read(): Promise<string[]> {
  const asked = kind.value;
  const query = { page: page.value, per_page: Number(amount.value) };
  let next = await api.get<LogReply>(path("logs"), { query: { type: asked, ...query } });
  let found = next.files ?? [];
  if (asked === "laravel") {
    found = laravelFiles(found);
    if (!found.length) {
      next = await api.get<LogReply>(path("logs"), { query: { type: "all", ...query } });
      found = laravelFiles(next.files ?? []);
    }
  }
  if (asked !== kind.value) return [];
  reply.value = next;
  files.value = found;
  if (file.value !== EVERY && !found.some((f) => f.path === file.value)) file.value = EVERY;
  return linesOf(found, file.value);
}

function choose(next: string): void {
  kind.value = next;
  file.value = EVERY;
  page.value = 1;
  files.value = [];
}
watch([file, amount], () => (page.value = 1));
</script>

<template>
  <section class="space-y-3">
    <div class="flex flex-wrap items-center gap-2">
      <SegmentedControl :model-value="kind" :options="options" variant="plain" size="md" aria-label="Kind of log" @update:model-value="choose" />
      <Select v-if="several" v-model="file" :options="choices" class="max-w-56 text-[13px]" aria-label="File" />
      <div class="ml-auto flex items-center gap-1">
        <Button v-if="pages > 1" variant="ghost" size="icon" class="size-8" :disabled="page >= pages" aria-label="Older lines" title="Older lines" @click="page += 1"><ChevronLeft /></Button>
        <span v-if="pages > 1" class="tnum text-xs text-muted-foreground">{{ page === 1 ? "Latest" : `Page ${page} of ${pages}` }}</span>
        <Button v-if="pages > 1" variant="ghost" size="icon" class="size-8" :disabled="page <= 1" aria-label="Newer lines" title="Newer lines" @click="page -= 1"><ChevronRight /></Button>
        <Select v-model="amount" :options="LINES" class="text-[13px]" aria-label="How many lines" />
      </div>
    </div>
    <InfoBanner v-for="warning in reply?.warnings ?? []" :key="warning" variant="warning">{{ warning }}</InfoBanner>
    <LogViewer :source="source" :title="title ?? ''" :read="read" :empty="empty" :file="`${name}-${open ? shortName(open.path) : `${kind}.log`}`" height="max(20rem, calc(100vh - 292px))" />
  </section>
</template>
