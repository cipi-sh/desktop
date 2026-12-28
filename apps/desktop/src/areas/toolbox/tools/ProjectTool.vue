<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import Section from "@/areas/servers/ui/Section.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { pickDirectory } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";

import { audit, lifecycle, project, type Release } from "../api";
import { copyText } from "../lib/copy";
import { score, toMarkdown, type Group } from "../lib/findings";
import { kept } from "../lib/kept";
import { judgeAudit, judgeEnv, judgeFiles, judgeVersions } from "../lib/project";
import { useSites } from "../lib/useSites";
import { errorText } from "../lib/words";
import FindingList from "../ui/FindingList.vue";
import SitePicker from "../ui/SitePicker.vue";

const route = useRoute();
const router = useRouter();
const { sites } = useSites();

const path = kept("project.path", "");
const php = kept<string | null>("project.php", null);
const groups = kept<Group[]>("project.groups", []);
const checked = kept("project.checked", "");
const problem = ref<string | null>(null);
const notes = ref<string[]>([]);
const busy = ref(false);
const copied = ref(false);
let turn = 0;

/** The folder of the project a site is of. */
const rootOf = (site: SiteEntry): string => site.document_root;
const empty = computed(() => groups.value.every((g) => !g.findings.length));

async function check(): Promise<void> {
  const root = path.value.trim();
  if (!root) return;
  const mine = ++turn;
  busy.value = true;
  problem.value = null;
  notes.value = [];
  try {
    const found = await project(root);
    const versions = php.value ? [{ product: "php", name: "PHP", version: php.value, from: "site" }, ...found.versions] : found.versions;
    const missed: string[] = [];
    const [known, known_holes] = await Promise.all([
      Promise.all(versions.map(async (v): Promise<[string, Release[] | null]> => [v.product, await lifecycle(v.product).catch((e: unknown) => (missed.push(`Until when ${v.name} is supported: ${errorText(e)}`), null))])),
      audit(root).catch((e: unknown) => (missed.push(`Known vulnerabilities: ${errorText(e)}`), null)),
    ]);
    if (mine !== turn) return;
    groups.value = [
      { id: "packages", title: "Packages", findings: [...(known_holes ? judgeAudit(known_holes) : []), ...judgeFiles(found)] },
      { id: "versions", title: "Versions", findings: judgeVersions(versions, new Map(known)) },
      { id: "env", title: "Environment file", findings: found.env ? judgeEnv(found.env) : [] },
    ];
    notes.value = missed;
    checked.value = root;
  } catch (error) {
    if (mine !== turn) return;
    groups.value = [];
    checked.value = "";
    problem.value = errorText(error);
  } finally {
    if (mine === turn) busy.value = false;
  }
}

function pick(site: SiteEntry): void {
  path.value = rootOf(site);
  php.value = site.php || null;
  void check();
}

async function choose(): Promise<void> {
  const picked = await pickDirectory(path.value || undefined);
  if (!picked) return;
  path.value = picked;
  php.value = sites.value.find((s) => rootOf(s) === picked)?.php ?? null;
  void check();
}

function typed(value: string): void {
  path.value = value;
  php.value = null;
}

async function copy(): Promise<void> {
  copied.value = await copyText(toMarkdown(checked.value, groups.value.filter((g) => g.findings.length)));
  setTimeout(() => (copied.value = false), 1600);
}

onMounted(() => {
  const { path: asked, php: version } = route.query;
  if (typeof asked !== "string" || !asked) return;
  void router.replace({ query: {} });
  path.value = asked;
  php.value = typeof version === "string" ? version : null;
  void check();
});
</script>

<template>
  <div class="space-y-6">
    <form class="flex gap-2" @submit.prevent="check">
      <Input :model-value="path" placeholder="/Users/you/Sites/shop" aria-label="Folder of the project" class="flex-1 bg-card font-mono text-[13px]" @update:model-value="typed" />
      <SitePicker :sites="sites" @pick="pick" />
      <Button variant="outline" @click="choose">Choose…</Button>
      <Button type="submit" :disabled="busy || !path.trim()"><Spinner v-if="busy" class="size-4" /> {{ busy ? "Checking" : "Check" }}</Button>
    </form>
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>
    <InfoBanner v-for="note in notes" :key="note" variant="warning">{{ note }}</InfoBanner>

    <div v-if="checked" class="space-y-6 transition-opacity" :class="busy ? 'opacity-50' : ''" data-testid="project-report">
      <div class="flex items-center gap-3">
        <p class="min-w-0 flex-1 truncate font-mono text-[12.5px] text-muted-foreground">{{ checked }}</p>
        <Button v-if="!empty" variant="outline" size="sm" @click="copy">{{ copied ? "Copied" : "Copy the report" }}</Button>
      </div>
      <InfoBanner v-if="empty">There is nothing here to check: no .env.example, no composer.lock and no package-lock.json.</InfoBanner>
      <template v-for="g in groups" :key="g.id">
        <Section v-if="g.findings.length" :title="g.title" :description="score(g.findings) === 100 ? undefined : g.id === 'env' ? 'Only the names are read. The values stay in the file.' : undefined" flush>
          <FindingList :findings="g.findings" />
        </Section>
      </template>
    </div>
  </div>
</template>
