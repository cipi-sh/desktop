<script setup lang="ts">
import { ExternalLink, ShieldCheck } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { ago, count, fullDate } from "../../../../lib/format";
import CopyText from "../../../../ui/CopyText.vue";
import Remote from "../../../../ui/Remote.vue";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import { useActions } from "../../../../useServer";
import { useApp } from "../../useApp";
import { useStored } from "../../../../useStored";
import { useRanged } from "../../../../useRanged";
import { sentence, severityTone, STATUSES, type Issues } from "./read";

/** What the scans found: the issues on one side, the chosen one with what to do about it on the other. */
defineProps<{ scanned: boolean }>();
const { path, data } = useApp();
const { run, isBusy } = useActions();
const route = useRoute();
const router = useRouter();

const status = useStored("scanner.status", "active");
const from = useRanged<Issues>(data("secscan/issues"), status, (api, of) => api.get(path("secscan", "issues"), { query: { status: of } }));
const issues = computed(() => from.value.value?.issues ?? []);
const chips = computed(() => {
  const by = from.value.value?.by_status ?? {};
  return [
    { key: "active", label: "Open", count: (by.open ?? 0) + (by.ack ?? 0) },
    { key: "fixed", label: "Fixed", count: by.fixed ?? 0 },
    { key: "false_positive", label: "Not an issue", count: by.false_positive ?? 0 },
    { key: "all", label: "All", count: Object.values(by).reduce((sum, n) => sum + n, 0) },
  ];
});
const open = computed(() => issues.value.find((issue) => issue.code === route.query.issue) ?? issues.value[0] ?? null);
const choose = (code: string): void => void router.replace({ query: { ...route.query, issue: code } });

const note = ref("");
watch(
  () => open.value?.code,
  () => (note.value = open.value?.note ?? ""),
  { immediate: true },
);
const key = computed(() => data(`secscan/issue/${open.value?.code}`));
const LABELS: Record<string, string> = { ack: "Accept", fixed: "Mark as fixed", "false-positive": "Mark as not an issue", reopen: "Reopen" };
const DONE: Record<string, string> = { ack: "accepted for now", fixed: "marked as fixed", "false-positive": "marked as not an issue", reopen: "open again" };
async function mark(to: string): Promise<void> {
  const issue = open.value;
  if (!issue) return;
  await run(key.value, (api) => api.put(path("secscan", "issues", issue.code), { status: to, ...(note.value.trim() ? { note: note.value.trim() } : {}) }), {
    label: `${LABELS[to]} ${issue.code}`,
    done: `${issue.code} is ${DONE[to]}`,
    refresh: [data("secscan/issues"), data("secscan"), "secscan"],
  });
}
</script>

<template>
  <Section title="Issues" description="An issue keeps its code from the day it is found until a scan no longer finds it." flush>
    <template #actions><FilterChips v-model="status" :chips="chips" label="Which issues" /></template>
    <Remote v-slot="{ data: read }" :from="from.from" what="The issues" height="320px" bare>
      <InfoBanner v-if="from.error.value" variant="destructive" class="m-4">{{ from.error.value.message }}</InfoBanner>
      <EmptyState
        v-if="!read.value.issues?.length"
        :icon="ShieldCheck"
        :title="status === 'active' ? (scanned ? 'Nothing open' : 'Not scanned yet') : 'None'"
        :description="status === 'active' ? (scanned ? 'The last scan found nothing to fix.' : 'What a scan finds is listed here, with what to do about it.') : 'No issue has this status.'"
      />
      <div v-else class="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] transition-opacity" :class="from.stale.value ? 'opacity-50' : ''">
        <ul class="divide-y self-start border-b" aria-label="Issues">
          <li v-for="issue in issues" :key="issue.code">
            <button
              type="button"
              class="block w-full border-l-2 px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
              :class="issue.code === open?.code ? 'border-live bg-selected' : 'border-transparent hover:bg-muted/50'"
              :aria-current="issue.code === open?.code"
              @click="choose(issue.code)"
            >
              <span class="flex items-center gap-3">
                <Status :tone="severityTone(issue.severity)">{{ sentence(issue.severity) }}</Status>
                <span v-if="issue.status !== 'open'" class="text-xs text-muted-foreground">{{ STATUSES[issue.status]?.word ?? issue.status }}</span>
                <span class="ml-auto font-mono text-xs text-muted-foreground">{{ issue.code }}</span>
              </span>
              <span class="mt-1 line-clamp-2 text-[13px] leading-snug">{{ issue.title }}</span>
            </button>
          </li>
        </ul>
        <article v-if="open" class="min-w-0 space-y-4 border-l p-5" :aria-label="open.code">
          <header>
            <p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              <Status :tone="severityTone(open.severity)">{{ sentence(open.severity) }}</Status>
              <span class="text-muted-foreground">{{ sentence(open.category) }}</span>
              <CopyText class="text-muted-foreground" :value="open.code" label="the code" />
            </p>
            <h4 class="selectable mt-2 font-display text-[15px] font-semibold leading-snug">{{ open.title }}</h4>
          </header>
          <div v-if="open.remedy">
            <p class="eyebrow">What to do</p>
            <p class="selectable mt-1 text-[13px] leading-relaxed">{{ open.remedy }}</p>
          </div>
          <div v-if="open.evidence">
            <p class="eyebrow">What was seen</p>
            <p class="selectable mt-1 break-words bg-muted px-3 py-2 font-mono text-[12px] leading-relaxed">{{ open.evidence }}</p>
          </div>
          <p class="text-xs leading-relaxed text-muted-foreground">
            First seen <span :title="fullDate(open.first_seen)">{{ ago(open.first_seen) }}</span>, last <span :title="fullDate(open.last_seen)">{{ ago(open.last_seen) }}</span>, in {{ count(open.seen, "scan") }}<template v-if="open.source">, by {{ open.source }}</template><template v-if="open.count">. It happened {{ count(open.count, "time") }}</template>.
            <button v-if="open.ref" type="button" class="ml-1 inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 hover:text-brand" @click="toastOnError('Could not open the page', () => openInBrowser(open?.ref ?? ''))">Read more <ExternalLink class="size-3" /></button>
          </p>
          <div class="space-y-2.5 border-t pt-4">
            <Input v-model="note" class="text-[13px]" maxlength="300" placeholder="A note, for whoever reads this after you" aria-label="Note" />
            <div class="flex flex-wrap gap-2">
              <template v-if="open.status === 'open' || open.status === 'ack'">
                <Button variant="outline" size="sm" :disabled="isBusy(key)" title="The next scan checks. Found again, it reopens by itself." @click="mark('fixed')">Mark as fixed</Button>
                <Button v-if="open.status === 'open'" variant="outline" size="sm" :disabled="isBusy(key)" title="It is known: it stays open and stops being new." @click="mark('ack')">Accept for now</Button>
                <Button v-else-if="note.trim() !== (open.note ?? '') && note.trim()" variant="outline" size="sm" :disabled="isBusy(key)" @click="mark('ack')">Save the note</Button>
                <Button variant="ghost" size="sm" :disabled="isBusy(key)" title="The check is wrong here. It is not counted, and not reported again." @click="mark('false-positive')">Not an issue</Button>
              </template>
              <Button v-else variant="outline" size="sm" :disabled="isBusy(key)" @click="mark('reopen')">Reopen</Button>
            </div>
          </div>
        </article>
      </div>
    </Remote>
  </Section>
</template>
