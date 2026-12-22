<script setup lang="ts">
import { Download, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { serviceTone } from "../../lib/status";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServerPage from "../../ui/ServerPage.vue";
import Status from "../../ui/Status.vue";
import { useActions, useServer, useServerData } from "../../useServer";
import PointInTime from "./PointInTime.vue";
import SlowQueries from "./SlowQueries.vue";
import UninstallEngine from "./UninstallEngine.vue";

interface Engine {
  engine: string;
  label?: string;
  status: string;
  port?: number;
  default?: boolean;
  /** Which server answers on port 3306: `mariadb` or `mysql`. */
  server?: string;
}
interface Engines {
  default: string | null;
  engines: Engine[];
  /** Whether a database server runs on this machine at all. Older Cipis do not say. */
  local?: boolean;
}

const { id } = useServer();
const engines = useServerData("dbs/engines", (api) => api.get<Engines>("/dbs/engines"));
const { run, isBusy } = useActions();

const NAMES: Record<string, string> = { mariadb: "MariaDB", mysql: "MySQL", pgsql: "PostgreSQL" };
const ready = (e: Engine): boolean => ["installed", "running"].includes(e.status);
const name = (e: Engine): string => e.label ?? NAMES[e.server ?? e.engine] ?? e.engine;
const uninstallable = computed(() => engines.data.value?.local !== undefined);
const uninstalling = ref<string | null>(null);
const key = (e: Engine): string => (e.engine === "mariadb" && e.server === "mysql" ? "mysql" : e.engine);

const install = (e: Engine): void =>
  void run(`engine/${e.engine}`, (api) => api.post("/dbs/engines/install", { engine: e.engine }), {
    label: `Install ${name(e)}`,
    confirm: { title: `Install ${name(e)}?`, body: "It takes a few minutes, and some memory for as long as it runs.", action: `Install ${name(e)}`, calm: true, icon: Download },
    done: `${name(e)} installed`,
    refresh: ["dbs/engines", "services", "status"],
  });
</script>

<template>
  <ServerPage title="Database engines" :refreshing="engines.refreshing.value" @refresh="engines.refresh()">
    <Remote v-slot="{ data }" :from="engines" what="Database engines" height="180px">
      <InfoBanner v-if="data.local === false">No database server runs on this machine: its apps read their databases elsewhere. Install one when an app needs a database here.</InfoBanner>
      <Section title="Engines" description="The database servers of this machine. New databases go to the default one." flush>
        <template #actions>
          <RouterLink :to="`/servers/${id}/databases`" class="text-[13px] text-brand underline-offset-4 hover:underline">See the databases</RouterLink>
        </template>
        <ul>
          <li v-for="engine in data.engines" :key="engine.engine" class="flex min-h-14 flex-wrap items-center gap-x-5 gap-y-1 border-b px-5 py-2.5 text-[13px] last:border-b-0">
            <div class="w-56 min-w-0">
              <span class="font-medium">{{ name(engine) }}</span>
              <span v-if="engine.default || data.default === engine.engine" class="ml-3 text-xs text-muted-foreground">Default</span>
            </div>
            <Status class="w-32" :tone="ready(engine) ? 'ok' : serviceTone(engine.status)">{{ engine.status.replace(/_/g, " ") }}</Status>
            <span class="flex-1 text-xs text-muted-foreground"><template v-if="ready(engine) && engine.port">Port <span class="font-mono">{{ engine.port }}</span></template></span>
            <Button v-if="!ready(engine)" variant="outline" size="sm" :disabled="isBusy(`engine/${engine.engine}`)" @click="install(engine)"><Download /> Install</Button>
            <Button v-else-if="uninstallable" variant="ghost" size="sm" :disabled="isBusy(`engine/${engine.engine}`)" @click="uninstalling = key(engine)">
              <Trash2 /> {{ engine.engine === "mariadb" ? "Replace or remove" : "Remove" }}
            </Button>
          </li>
          <li v-if="!data.engines.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">The server listed no engine.</li>
        </ul>
      </Section>
    </Remote>
    <SlowQueries />
    <PointInTime />
    <UninstallEngine v-if="uninstalling" :engine="uninstalling" @close="uninstalling = null" />
  </ServerPage>
</template>
