<script setup lang="ts">
import { ArrowUpRight, Settings2 } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { toServerError } from "../../../api";
import { ago, count, day, duration, fullDate, str } from "../../../lib/format";
import { confirm } from "../../../ui/confirm";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useServer, useServerData } from "../../../useServer";
import { appType, engineLabel, envOf, hasOwnServer, hasReleases, isNode, isOctane, kindLabel, repositoryUrl, runtimeLabel, sharedByType, sharedDirs, triggerLabel, type Engine } from "../app";
import { useDeploy } from "../deploy/data";
import { useDialogs } from "../dialogs";
import type { NodeInfo } from "../edit/form";
import SectionLink from "../SectionLink.vue";
import { useApp } from "../useApp";

/** What the app is, where it lives and how to reach it. */
const { server } = useServer();
const { app, name, path, data } = useApp();
const { editing } = useDialogs();
const { run, isBusy } = useActions();
const { status } = useDeploy(name);
const type = computed(() => appType(app.value));

const engines = useServerData<{ engines?: Engine[] }>("dbs/engines", (api) => api.get("/dbs/engines"));
const health = useServerData<{ enabled?: boolean; state?: string | null; failcount?: number }>(data("health"), (api) => api.get(path("health")));
const node = useServerData<NodeInfo>(data("node"), (api) => api.get(path("node")), { immediate: isNode(app.value) });

interface Search {
  installed?: boolean;
  running?: boolean;
  version?: string;
  apps?: Record<string, { prefix?: string }> | [];
}
const search = useServerData<Search>("search", (api) => api.get("/search"), { immediate: type.value === "laravel" });
const searching = computed(() => (search.data.value?.apps as Record<string, { prefix?: string }> | undefined)?.[name] ?? null);

const last = computed(() => status.value?.last ?? null);
const repository = computed(() => str(app.value.repository));
const page = computed(() => repositoryUrl(repository.value));
const user = computed(() => str(app.value.user) || name);
const databases = computed(() => {
  const own = engineLabel(app.value.engine, engines.data.value?.engines);
  return [...(own ? [{ name, engine: own }] : []), ...(app.value.databases ?? []).filter((db) => !(own && db.name === name)).map((db) => ({ name: db.name, engine: engineLabel(db.engine, engines.data.value?.engines) }))];
});
const check = computed(() => {
  const at = health.data.value;
  if (!at) return null;
  if (!at.enabled) return { tone: "idle", word: "Off" } as const;
  if (at.state === "ok") return { tone: "ok", word: "Answers" } as const;
  return at.state === "fail" ? ({ tone: "bad", word: `Failed ${count(at.failcount ?? 1, "time")}` } as const) : ({ tone: "idle", word: "Waiting for its first check" } as const);
});

const open = (url: string): Promise<boolean> => toastOnError("Could not open the browser", () => openInBrowser(url));

async function setSearch(on: boolean): Promise<void> {
  if (!on && !(await confirm({ title: `Turn search off for ${name}?`, body: "Its key stops working and the app goes back to the SCOUT_DRIVER it had. The indexes stay on the server.", action: "Turn off" }))) return;
  await run("search", (api) => api.post(path("search", on ? "enable" : "disable")), { label: on ? "Turn search on" : "Turn search off", done: on ? "Search is on" : "Search is off", refresh: ["search"] });
}
</script>

<template>
  <Section title="Details">
    <template #actions>
      <Button variant="outline" size="sm" @click="editing = true"><Settings2 /> Change settings</Button>
    </template>
    <Details :columns="2">
      <DetailRow label="Type" :value="kindLabel(app)" />
      <DetailRow label="Runs on"><span>{{ runtimeLabel(app) }}<template v-if="isOctane(app)">, Octane<template v-if="app.octane_port"> on port {{ app.octane_port }}</template></template></span></DetailRow>
      <DetailRow label="Last deploy">
        <template v-if="last">
          <span :class="last.result === 'failed' ? 'text-destructive' : ''" :title="fullDate(last.finished_at)">{{ last.result === "failed" ? "Failed" : last.kind === "rollback" ? "Rolled back" : `Release ${last.release ?? ""}` }}, {{ ago(last.finished_at) }}</span>
          <span class="block text-xs text-muted-foreground"><template v-if="typeof last.duration === 'number'">{{ duration(last.duration) }}, started</template><template v-else>Started</template> by {{ triggerLabel(last.trigger) }}. <SectionLink section="deploy">History</SectionLink></span>
        </template>
        <span v-else class="text-faint">{{ hasReleases(app) || repository ? "Not deployed yet" : "Uploaded files, no deploys" }}</span>
      </DetailRow>
      <DetailRow label="Health check">
        <span class="flex items-center gap-3"><Status v-if="check" :tone="check.tone">{{ check.word }}</Status><span v-else-if="health.error.value" class="text-faint">Unknown</span><Spinner v-else class="size-3.5" /><SectionLink section="health" class="text-xs">{{ check?.tone === "idle" && check.word === "Off" ? "Turn on" : "See" }}</SectionLink></span>
      </DetailRow>
      <DetailRow label="Repository">
        <button v-if="page" type="button" class="inline-flex max-w-full items-center gap-1 font-mono text-[12.5px] hover:text-brand" title="Open in the browser" @click="open(page)"><span class="truncate">{{ repository }}</span><ArrowUpRight class="size-3.5 shrink-0 text-faint" /></button>
        <span v-else-if="repository" class="selectable break-all font-mono text-[12.5px]">{{ repository }}</span>
        <span v-else class="text-faint">None, uploads over SFTP</span>
        <span v-if="app.public_repository" class="block text-xs text-muted-foreground">Public, read without a key</span>
      </DetailRow>
      <DetailRow label="Branch" :value="app.branch" mono />
      <DetailRow label="Environment"><span class="font-mono text-[12.5px]">{{ envOf(app) }}</span></DetailRow>
      <DetailRow label="Databases">
        <span v-for="db in databases" :key="db.name" class="block"><span class="font-mono text-[12.5px]">{{ db.name }}</span> <span class="text-xs text-muted-foreground">{{ db.engine }}</span></span>
        <span v-if="databases.length === 0" class="text-faint">None</span>
      </DetailRow>
      <DetailRow label="Domains">
        <span class="block font-mono text-[12.5px]">{{ app.domain }}</span>
        <span v-for="alias in (app.aliases ?? []).slice(0, 3)" :key="alias" class="block font-mono text-[12.5px] text-muted-foreground">{{ alias }}</span>
        <SectionLink v-if="(app.aliases ?? []).length > 3" section="domains" class="text-xs">{{ (app.aliases ?? []).length - 3 }} more</SectionLink>
      </DetailRow>
      <DetailRow label="SSH and SFTP"><CopyText v-if="server?.ip" :value="`ssh ${user}@${server.ip}`" label="the SSH command" /><CopyText v-else :value="user" label="the user" /></DetailRow>
      <DetailRow label="Folder" :value="`/home/${name}`" copy />
      <DetailRow label="Created" :value="app.created_at ? day(app.created_at) : null" />
      <template v-if="node.data.value && isNode(app)">
        <DetailRow label="Build" :value="node.data.value.build" mono />
        <DetailRow v-if="hasOwnServer(app)" label="Start" :value="node.data.value.start" mono />
        <DetailRow v-if="hasOwnServer(app)" label="Health path" :value="node.data.value.health_path || '/'" mono />
        <DetailRow v-else label="Output folder" :value="node.data.value.output || 'dist'" mono />
      </template>
      <DetailRow v-if="'shared_dirs' in app && type !== 'custom'" label="Kept between releases">
        <span v-if="sharedByType(type)" class="block text-[12.5px]" :class="sharedByType(type).includes('/') ? 'font-mono' : ''">{{ sharedByType(type) }}</span>
        <span v-for="dir in sharedDirs(app)" :key="dir" class="block font-mono text-[12.5px]">{{ dir }}</span>
        <span v-if="!sharedByType(type) && sharedDirs(app).length === 0" class="text-faint">Nothing</span>
      </DetailRow>
      <DetailRow v-if="hasOwnServer(app) && app.switch" label="At a deploy" :value="app.switch === 'recreate' ? 'Stops, then starts the new release' : 'Starts the new release beside the old one'" />
    </Details>
  </Section>

  <Section v-if="type === 'laravel' && !(search.error.value && toServerError(search.error.value).unsupported)" title="Search" description="Meilisearch for Laravel Scout, with a key that only opens the indexes of this app.">
    <Remote v-slot="{ data: found }" :from="search" what="Search" height="3.5rem" bare>
      <p v-if="!found.installed" class="text-[13px] text-muted-foreground">Meilisearch is not on this server. Install it there with <code class="font-mono text-[12.5px]">sudo cipi search install</code>.</p>
      <div v-else class="flex items-center gap-4">
        <Status :tone="searching ? 'ok' : 'idle'">{{ searching ? "On" : "Off" }}</Status>
        <span class="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">Meilisearch {{ found.version }}{{ found.running ? "" : ", stopped" }}<template v-if="searching?.prefix">, indexes <code class="font-mono text-[12.5px]">{{ searching.prefix }}*</code></template></span>
        <Button variant="outline" size="sm" :disabled="isBusy('search') || (!searching && !found.running)" @click="setSearch(!searching)"><Spinner v-if="isBusy('search')" class="size-3.5" />{{ searching ? "Turn off" : "Turn on" }}</Button>
      </div>
    </Remote>
  </Section>
</template>
