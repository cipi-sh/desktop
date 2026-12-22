<script setup lang="ts">
import { Download, PackageSearch } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";

import { downloadFrom, toServerError } from "../../../api";
import { ago } from "../../../lib/format";
import Check from "../../../ui/Check.vue";
import DataTable from "../../../ui/DataTable.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import { useServer } from "../../../useServer";
import SectionLink from "../SectionLink.vue";
import { useApp } from "../useApp";
import { useStored } from "../../../useStored";
import { useRanged } from "../../../useRanged";
import { ecosystemName, matching, rowsOf, type Sbom } from "./sbom/read";

/** What the live release is made of, to look through or to hand over. */
const { name, path, data } = useApp();
const { id } = useServer();
const toast = useToast();

const dev = useStored("sbom.dev", "");
const from = useRanged<Sbom | { none: string }>(data("sbom"), dev, async (api, withDev) => {
  try {
    return await api.get<Sbom>(path("sbom"), { query: { format: "summary", dev: withDev || undefined }, timeout: 120 });
  } catch (e) {
    const error = toServerError(e);
    if (error.code === "conflict") return { none: error.message };
    throw error;
  }
});
const sbom = computed(() => (from.value.value && "total" in from.value.value ? from.value.value : null));
const rows = computed(() => (sbom.value ? rowsOf(sbom.value) : []));

const PAGE = 150;
const ecosystem = ref("");
const filter = ref("");
const show = ref(PAGE);
const found = computed(() => matching(rows.value, ecosystem.value, filter.value));
watch([ecosystem, filter], () => (show.value = PAGE));
watch(sbom, (next) => {
  if (ecosystem.value && !next?.counts?.[ecosystem.value]) ecosystem.value = "";
});
const chips = computed(() => [{ key: "", label: "All", count: sbom.value?.total ?? 0 }, ...Object.entries(sbom.value?.counts ?? {}).map(([key, count]) => ({ key, label: ecosystemName(key), count }))]);
const COLUMNS = [
  { key: "name", label: "Component", mono: true, class: "break-all" },
  { key: "version", label: "Version", mono: true },
  { key: "ecosystem", label: "From", from: "lg" as const },
  { key: "licence", label: "Licence", from: "md" as const },
];

const saving = ref("");
async function save(format: "cyclonedx" | "spdx"): Promise<void> {
  saving.value = format;
  const file = `${name}-${sbom.value?.release ?? "live"}.${format === "spdx" ? "spdx" : "cdx"}.json`;
  await toastOnError("Could not save the list", async () => {
    if (await downloadFrom(id, path("sbom"), file, { format, dev: dev.value || undefined })) toast.success("Saved", file);
  });
  saving.value = "";
}
</script>

<template>
  <Remote v-slot="{ data: read }" :from="from.from" what="The bill of materials" height="420px">
    <InfoBanner v-if="from.error.value" variant="destructive">{{ from.error.value.message }}</InfoBanner>
    <EmptyState v-if="'none' in read.value" :icon="PackageSearch" title="Nothing is live yet" description="The list is read from the live release, so the app has to be deployed first.">
      <SectionLink class="text-[13px]" section="deploy">Go to its deploys</SectionLink>
    </EmptyState>
    <template v-else>
      <Section title="Bill of materials" flush>
        <template #description>
          Every component of release <span class="font-mono">{{ read.value.release }}</span><template v-if="read.value.commit"> at <span class="font-mono" :title="read.value.commit">{{ read.value.commit.slice(0, 7) }}</span></template><template v-if="read.value.sources?.length">, from {{ read.value.sources.join(", ") }}</template><template v-if="read.value.generated_at">, read {{ ago(read.value.generated_at) }}</template>.
        </template>
        <template #actions>
          <Button variant="outline" size="sm" :disabled="!!saving" @click="save('cyclonedx')"><Spinner v-if="saving === 'cyclonedx'" class="size-4" /><Download v-else /> CycloneDX</Button>
          <Button variant="outline" size="sm" :disabled="!!saving" @click="save('spdx')"><Spinner v-if="saving === 'spdx'" class="size-4" /><Download v-else /> SPDX</Button>
        </template>
        <InfoBanner v-for="warning in read.value.warnings ?? []" :key="warning" variant="warning" class="m-4">{{ warning }}</InfoBanner>
        <p v-if="!read.value.total" class="px-5 py-10 text-center text-[13px] text-muted-foreground">No file of a package manager is in this release, so there is nothing to list.</p>
        <template v-else>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-5 py-3">
            <Input v-model="filter" class="h-8 w-44 text-[13px] lg:w-56" placeholder="Name, version or licence" aria-label="Filter components" />
            <FilterChips v-model="ecosystem" class="min-w-0 flex-1" :chips="chips" label="Where components come from" />
            <Check :model-value="dev === '1'" label="For development too" @update:model-value="dev = $event ? '1' : ''" />
          </div>
          <div class="transition-opacity" :class="from.stale.value ? 'opacity-50' : ''">
            <DataTable :rows="found.slice(0, show)" :columns="COLUMNS" :row-key="(row) => row.key" label="Components" :empty="`No component has “${filter}” in it.`">
              <template #name="{ row }"><span class="selectable" :title="row.purl">{{ row.name }}</span><span v-if="row.kind" class="font-sans text-xs text-muted-foreground"> {{ row.kind }}</span><span v-if="row.dev" class="ml-2 border px-1 font-sans text-[11px] text-muted-foreground">development</span></template>
              <template #ecosystem="{ row }"><span class="text-muted-foreground">{{ ecosystemName(row.ecosystem) }}</span></template>
            </DataTable>
          </div>
          <div v-if="found.length > show" class="flex items-center gap-4 border-t px-5 py-3">
            <Button variant="outline" size="sm" @click="show += 500">Show more</Button>
            <span class="text-xs text-muted-foreground">{{ show }} of {{ found.length }}</span>
          </div>
        </template>
        <template #note>CycloneDX and SPDX are what scanners, customers and auditors ask for. Nothing is fetched for them: they are read from the release itself.</template>
      </Section>
    </template>
  </Remote>
</template>
