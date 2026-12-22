<script setup lang="ts">
import { openPath } from "@tauri-apps/plugin-opener";
import { ArrowLeft, FileJson, Printer } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";

import { saveText } from "../../../../api";
import { count, duration, moment } from "../../../../lib/format";
import Figure from "../../../../ui/Figure.vue";
import Figures from "../../../../ui/Figures.vue";
import Remote from "../../../../ui/Remote.vue";
import Section from "../../../../ui/Section.vue";
import Status from "../../../../ui/Status.vue";
import { useServer, useServerData } from "../../../../useServer";
import { useApp } from "../../useApp";
import { gradeTone, sentence, severityTone, type Report } from "./read";

/** One report, whole. What failed comes first; what passed is folded. */
const props = defineProps<{ id: string }>();
const emit = defineEmits<{ back: [] }>();
const { name, path, data } = useApp();
const { api } = useServer();
const toast = useToast();

const from = useServerData<Report>(data(`secscan/report/${props.id}`), (server) => server.get(path("secscan", "reports", props.id)));
const checks = computed(() => from.data.value?.checks ?? []);
const failed = computed(() => checks.value.filter((c) => c.status === "fail"));
const others = computed(() =>
  [
    { key: "pass", label: "passed" },
    { key: "skip", label: "not run" },
  ].map((group) => ({ ...group, rows: checks.value.filter((c) => c.status === group.key) })).filter((group) => group.rows.length),
);

const printing = ref(false);
const saveJson = (report: Report): Promise<unknown> => toastOnError("Could not save the report", () => saveText(`secscan-${name}-${report.id}.json`, JSON.stringify(report, null, 2)));
/** A webview has no window to print from, so the page is saved, and the browser prints it. */
async function savePage(): Promise<void> {
  printing.value = true;
  await toastOnError("Could not save the report", async () => {
    const page = await api.get<{ output?: string }>(path("secscan", "reports", props.id, "page"), { query: { format: "html" }, timeout: 60 });
    const file = await saveText(`secscan-${name}-${props.id}.html`, String(page.output ?? ""));
    if (file) toast.success("Report saved", "Open it in the browser to print it or to save it as a PDF.", 10_000, { label: "Open", run: () => void toastOnError("Could not open the report", () => openPath(file)) });
  });
  printing.value = false;
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <Button variant="ghost" size="sm" class="-ml-2" @click="emit('back')"><ArrowLeft /> All reports</Button>
    <span class="min-w-0 flex-1 truncate text-[13px] text-muted-foreground"><template v-if="from.data.value">{{ moment(from.data.value.finished_at) }}, {{ from.data.value.profile }}, {{ duration(from.data.value.duration_s) }}</template></span>
    <template v-if="from.data.value">
      <Button variant="outline" size="sm" @click="saveJson(from.data.value)"><FileJson /> Save as JSON</Button>
      <Button variant="outline" size="sm" :disabled="printing" @click="savePage"><Spinner v-if="printing" class="size-4" /><Printer v-else /> Save to print</Button>
    </template>
  </div>
  <Remote v-slot="{ data: report }" :from="from" what="The report" height="360px">
    <Figures>
      <Figure label="Score" :value="report.grade" :tone="gradeTone(report.grade)" :note="`${report.score} of 100`" />
      <Figure label="Failed" :value="report.summary?.failed ?? failed.length" />
      <Figure label="Passed" :value="report.summary?.passed ?? 0" />
      <Figure label="New" :value="report.summary?.new ?? 0" note="since the scan before" :tone="report.summary?.new ? 'warn' : undefined" />
    </Figures>
    <Section title="Failed" :count="failed.length" flush>
      <p v-if="!failed.length" class="px-5 py-6 text-[13px] text-muted-foreground">Every check that ran has passed.</p>
      <ul v-else class="divide-y">
        <li v-for="check in failed" :key="check.key" class="px-5 py-3 text-[13px]">
          <p class="flex items-start gap-4"><Status class="w-20 shrink-0" :tone="severityTone(check.severity)">{{ sentence(check.severity) }}</Status><span class="min-w-0 flex-1 font-medium">{{ check.title }}</span><span class="font-mono text-xs text-muted-foreground">{{ check.issue }}</span></p>
          <div class="ml-24 mt-1 space-y-1">
            <p v-if="check.evidence" class="selectable break-words font-mono text-[12px] text-muted-foreground">{{ check.evidence }}</p>
            <p v-if="check.remedy" class="selectable leading-relaxed">{{ check.remedy }}</p>
          </div>
        </li>
      </ul>
    </Section>
    <details v-for="group in others" :key="group.key" class="group border bg-card">
      <summary class="cursor-pointer px-5 py-3 text-[13px] font-medium hover:bg-muted/50">{{ count(group.rows.length, "check") }} {{ group.label }}</summary>
      <ul class="divide-y border-t">
        <li v-for="check in group.rows" :key="check.key" class="flex flex-wrap gap-x-4 px-5 py-2 text-[13px]"><span>{{ check.title }}</span><span v-if="check.evidence" class="min-w-0 break-words font-mono text-[12px] text-muted-foreground">{{ check.evidence }}</span></li>
      </ul>
    </details>
    <Section title="What ran" flush>
      <ul class="divide-y">
        <li v-for="engine in report.engines ?? []" :key="engine.id" class="flex flex-wrap items-baseline gap-x-4 px-5 py-2.5 text-[13px]">
          <span class="min-w-0 flex-1">{{ engine.label }}</span>
          <span class="tnum text-xs text-muted-foreground">{{ engine.ran ? `${count(engine.findings, "finding")}, ${Math.round(engine.seconds)} s` : "did not run" }}{{ engine.note ? `, ${engine.note}` : "" }}</span>
        </li>
      </ul>
      <template v-if="report.disclaimer" #note>{{ report.disclaimer }}</template>
    </Section>
  </Remote>
</template>
