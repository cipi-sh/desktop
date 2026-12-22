<script setup lang="ts">
import { Download } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Select from "@/components/ui/Select.vue";

import { legacyVersions, missingVersions, type PhpList } from "../../lib/php";
import { serviceTone } from "../../lib/status";
import CopyText from "../../ui/CopyText.vue";
import DataTable from "../../ui/DataTable.vue";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useActions, useServerData } from "../../useServer";
import PhpSettings from "./PhpSettings.vue";

const php = useServerData("php", (api) => api.get<PhpList>("/php"));
const { run, isBusy } = useActions();

const legacy = computed(() => (php.data.value ? legacyVersions(php.data.value) : []));
const missing = computed(() => (php.data.value ? missingVersions(php.data.value) : []));
const chosen = ref("");
const version = computed({
  get: () => (missing.value.includes(chosen.value) ? chosen.value : (missing.value[0] ?? "")),
  set: (v) => (chosen.value = v),
});

function install(): void {
  void run("php/install", (api) => api.post("/php/install", { version: version.value }), {
    label: `Install PHP ${version.value}`,
    done: `PHP ${version.value} installed`,
    refresh: ["php", "php/ini", "status", "services"],
  });
}
</script>

<template>
  <ServerPage title="PHP" :refreshing="php.refreshing.value" @refresh="php.refresh()">
    <Remote v-slot="{ data }" :from="php" what="PHP" height="180px">
      <Section title="Versions" description="Several live side by side. Each app picks its own on its page." flush>
        <template v-if="missing.length" #actions>
          <Select v-model="version" :options="missing.map((v) => ({ value: v, label: `PHP ${v}` }))" aria-label="Version to install" />
          <Button variant="outline" size="sm" :disabled="isBusy('php/install')" @click="install"><Download /> Install PHP {{ version }}</Button>
        </template>
        <DataTable
          label="PHP versions"
          :rows="data.versions"
          :row-key="(v) => v.version"
          empty="No PHP on this server."
          :columns="[
            { key: 'version', label: 'Version' },
            { key: 'status', label: 'PHP-FPM' },
            { key: 'apps', label: 'Apps', align: 'right', mono: true },
          ]"
        >
          <template #version="{ row }">
            <span class="font-medium">PHP {{ row.version }}</span>
            <span v-if="row.default || data.default === row.version" class="ml-3 text-xs text-muted-foreground">Command line default</span>
            <span v-if="legacy.includes(row.version)" class="ml-3 text-xs text-warning">No longer offered</span>
          </template>
          <template #status="{ row }"><Status :tone="serviceTone(row.status)">{{ row.status || "unknown" }}</Status></template>
        </DataTable>
        <template #note>
          <template v-if="legacy.length">
            {{ legacy.length === 1 ? `PHP ${legacy[0]} was` : `PHP ${legacy.join(" and ")} were` }} installed by an older Cipi. {{ legacy.length === 1 ? "Its apps" : "Their apps" }} keep running; move them to a newer one from their page.
          </template>
          <span class="flex flex-wrap items-center gap-x-1.5">Removing a version and changing the command line default are done on the server: <CopyText value="sudo cipi php" label="command" /></span>
        </template>
      </Section>
    </Remote>
    <PhpSettings />
  </ServerPage>
</template>
