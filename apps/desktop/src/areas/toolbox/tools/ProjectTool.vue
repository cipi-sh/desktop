<script setup lang="ts">
import { FileKey, FolderOpen, History, PackageSearch } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import Section from "@/areas/servers/ui/Section.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import { pickDirectory } from "@/ipc/client";
import type { SiteEntry } from "@/ipc/types";

import { audit, lifecycle, project, type Release } from "../api";
import { count, toMarkdown, type Group } from "../lib/findings";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { folderOf, judgeAudit, judgeEnv, judgeFiles, judgeVersions } from "../lib/project";
import { recentOf, remember } from "../lib/recent";
import { useSites } from "../lib/useSites";
import { errorText } from "../lib/words";
import Awaiting from "../ui/Awaiting.vue";
import CopyButton from "../ui/CopyButton.vue";
import FindingList from "../ui/FindingList.vue";
import Progress from "../ui/Progress.vue";
import QuickPicks from "../ui/QuickPicks.vue";

const route = useRoute();
const router = useRouter();
const { sites, ready } = useSites();

const path = kept("project.path", "");
const php = kept<string | null>("project.php", null);
const groups = kept<Group[]>("project.groups", []);
const checked = kept("project.checked", "");
/** What could not be found out: without it a report looks complete. */
const notes = kept<string[]>("project.notes", []);
const recent = recentOf("project");
const problem = ref<string | null>(null);
const step = ref<string | null>(null);
let turn = 0;

/** The folder of the project a site is of. */
const rootOf = (site: SiteEntry): string => site.document_root;
const empty = computed(() => groups.value.every((g) => !g.findings.length));
const todo = computed(() => groups.value.reduce((sum, g) => sum + count(g.findings, "fail"), 0));

async function check(): Promise<void> {
  const root = folderOf(path.value);
  if (!root) return;
  const mine = ++turn;
  path.value = root;
  step.value = "Reading the project";
  problem.value = null;
  try {
    // Which PHP runs it is known to the site, and not to the folder.
    if (!php.value) {
      await ready;
      if (mine !== turn) return;
      php.value = sites.value.find((s) => rootOf(s) === root)?.php ?? null;
    }
    const found = await project(root);
    if (mine !== turn) return;
    step.value = "Looking up the packages and the versions";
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
    remember("project", root);
  } catch (error) {
    if (mine !== turn) return;
    groups.value = [];
    notes.value = [];
    checked.value = "";
    problem.value = errorText(error);
  } finally {
    if (mine === turn) step.value = null;
  }
}

/** `version` is the PHP of the site, when that is known already. */
function pick(folder: string, version: string | null = null): void {
  path.value = folder;
  php.value = version;
  void check();
}

async function choose(): Promise<void> {
  const picked = await pickDirectory(path.value || undefined);
  if (picked) pick(picked);
}

function typed(value: string): void {
  path.value = value;
  php.value = null;
}

function clear(): void {
  turn++;
  typed("");
  groups.value = [];
  notes.value = [];
  checked.value = "";
  problem.value = null;
  step.value = null;
}

const WAITING = [
  { icon: PackageSearch, title: "Packages", text: "Those of composer.lock and package-lock.json with a known vulnerability, and the version that fixes it." },
  { icon: History, title: "Versions", text: "Until when PHP, Laravel, Vue and the others are supported." },
  { icon: FileKey, title: "Environment file", text: "What is in .env.example and not in .env, and the other way round. Only the names are read." },
];

useTool("project", { take: pick, clear, empty: () => !path.value && !checked.value && !problem.value, again: () => void check() });

onMounted(() => {
  const { path: asked, php: version } = route.query;
  if (typeof asked !== "string" || !asked) return;
  void router.replace({ query: {} });
  pick(asked, typeof version === "string" ? version : null);
});
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-3">
      <form class="flex gap-2" @submit.prevent="check">
        <Input :model-value="path" placeholder="/Users/you/Sites/shop" aria-label="Folder of the project" class="flex-1 bg-card font-mono text-[13px]" autofocus @update:model-value="typed" />
        <Button variant="outline" class="bg-card" @click="choose"><FolderOpen /> Choose a folder</Button>
        <Button type="submit" :disabled="!!step || !path.trim()">Check the project</Button>
      </form>
      <QuickPicks :recent="recent" :current="path" :sites="sites" @pick="pick" @site="(s) => pick(rootOf(s), s.php || null)" />
    </div>
    <Progress v-if="step" :step="step" />
    <InfoBanner v-if="problem" variant="destructive">{{ problem }}</InfoBanner>

    <div v-if="checked" class="space-y-6 transition-opacity" :class="step ? 'opacity-50' : ''" data-testid="project-report">
      <div class="flex items-center gap-3">
        <div class="min-w-0 flex-1">
          <h3 class="font-display text-[17px] font-semibold">{{ empty ? "Nothing to check" : todo ? `${todo} to fix` : "Nothing urgent to fix" }}</h3>
          <p class="selectable truncate font-mono text-[12.5px] text-muted-foreground">{{ checked }}</p>
        </div>
        <CopyButton v-if="!empty" big label="Copy the report" :value="toMarkdown(checked, groups.filter((g) => g.findings.length))" />
      </div>
      <InfoBanner v-for="note in notes" :key="note" variant="warning">{{ note }}</InfoBanner>
      <InfoBanner v-if="empty">There is no .env.example, no composer.lock and no package-lock.json in this folder. Is it the one of the project?</InfoBanner>
      <template v-for="g in groups" :key="g.id">
        <Section v-if="g.findings.length" :title="g.title" :description="g.id === 'env' ? 'Only the names are read. The values stay in the file.' : undefined" flush>
          <FindingList :findings="g.findings" />
        </Section>
      </template>
    </div>
    <Awaiting v-else-if="!step && !problem" title="Choose a project to see what needs care in it" :items="WAITING" />
  </div>
</template>
