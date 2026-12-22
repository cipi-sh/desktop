<script setup lang="ts">
import { Copy, Database, Ellipsis, Files, Pencil, Plus, Search, Star, Trash2, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import EmptyState from "@/components/ui/EmptyState.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import Input from "@/components/ui/Input.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { copyWithToast, toastOnError } from "@/lib/toastActions";
import { cn, humaniseAgo } from "@/lib/utils";

import { vaultDuplicateItem, vaultRestoreItems, vaultSetFavorite, vaultTrashItems, type ItemSummary } from "../api";
import { useVault } from "../useVault";
import VaultGate from "../VaultGate.vue";
import { dbCopyLink, dbLink, dbSsh, dbTestSaved, type Report } from "./api";
import { ask } from "./ask";
import AskDialog from "./AskDialog.vue";
import ConnectionDialog from "./ConnectionDialog.vue";
import { groups, recent } from "./connections";
import EngineMark from "./EngineMark.vue";
import { ENGINES, ENVIRONMENT_TONE, environmentLabel, localId } from "./engines";
import EnvironmentMark from "./EnvironmentMark.vue";
import JobsMenu from "./JobsMenu.vue";
import { useLocalDatabases } from "./local";
import { openDatabase, openLocalDatabase } from "./open";
import { recall } from "./remember";
import TestReport from "./TestReport.vue";
import { disconnect, openWorkspaces } from "./workspace";

/** The saved connections by project, and the databases this computer runs. */
const route = useRoute();
const router = useRouter();
const toast = useToast();
const { items, projects, open } = useVault();
const { services } = useLocalDatabases();

const SEARCH_KEY = "cipi.db.list";
const kept = recall<{ text: string; environment: string; selected: string }>(sessionStorage, SEARCH_KEY);
const text = ref(kept?.text ?? "");
const environment = ref(kept?.environment ?? "");
const selected = ref(String(route.query["item"] ?? kept?.selected ?? ""));
watch([text, environment, selected], () => sessionStorage.setItem(SEARCH_KEY, JSON.stringify({ text: text.value, environment: environment.value, selected: selected.value })));

const all = computed(() => items.value.filter((i) => i.kind === "database"));
const shown = computed(() => groups(items.value, projects.value, { text: text.value, environment: environment.value }));
const flat = computed(() => shown.value.flatMap((g) => g.items));
const lately = computed(() => (text.value || environment.value ? [] : recent(items.value)));
const chips = computed(() => {
  const count = (e: string): number => all.value.filter((i) => !e || i.environment === e).length;
  const used = ["production", "staging", "development"].filter((e) => count(e));
  return used.length > 1 ? [{ key: "", label: "All", count: count("") }, ...used.map((e) => ({ key: e, label: environmentLabel(e as ItemSummary["environment"]), count: count(e) }))] : [];
});
const current = computed(() => all.value.find((i) => i.id === selected.value) ?? flat.value[0] ?? null);
const projectOf = (item: ItemSummary): string => projects.value.find((p) => p.id === item.project_id)?.name ?? "";
const running = computed(() => services.value.filter((s) => s.running));
const isOpen = (id: string): boolean => openWorkspaces.value.some((w) => w.id === id && w.state === "open");

const search = ref<InstanceType<typeof Input> | null>(null);
const editing = ref<{ id: string | null } | null>(null);
watch(
  () => route.query["new"],
  (asked) => {
    if (!asked) return;
    editing.value = { id: null };
    void router.replace({ path: "/vault/databases" });
  },
  { immediate: true },
);
let clear: () => void = () => {};
onMounted(() => {
  clear = registerViewActions({ find: () => search.value?.focus(), create: () => (editing.value = { id: null }) });
});
onBeforeUnmount(() => clear());

function onSaved(id: string, open: boolean): void {
  selected.value = id;
  report.value = null;
  if (open) void openDatabase({ itemId: id });
}
function step(by: number): void {
  const at = flat.value.findIndex((i) => i.id === current.value?.id);
  const next = flat.value[Math.min(Math.max(at + by, 0), flat.value.length - 1)];
  if (!next) return;
  selected.value = next.id;
  requestAnimationFrame(() => document.querySelector(`[data-connection="${next.id}"]`)?.scrollIntoView?.({ block: "nearest" }));
}
function onListKey(event: KeyboardEvent): void {
  if (event.key === "ArrowDown") step(1);
  else if (event.key === "ArrowUp") step(-1);
  else if (event.key === "Enter" && current.value) void openDatabase({ itemId: current.value.id });
  else if (event.key === "Escape" && text.value) text.value = "";
  else return;
  event.preventDefault();
}

// What can be done to the one on the right

const report = ref<Report | null>(null);
const testing = ref(false);
const sshId = ref<string | null>(null);
let run = 0;
watch(
  () => current.value?.id,
  () => {
    run += 1;
    report.value = null;
    testing.value = false;
  },
);
async function test(item: ItemSummary): Promise<void> {
  run += 1;
  const mine = run;
  testing.value = true;
  report.value = null;
  try {
    const [found, ssh] = await Promise.all([dbTestSaved(item.id), dbSsh(item.id)]);
    if (mine !== run) return;
    sshId.value = ssh;
    report.value = found;
  } catch (e) {
    if (mine === run) toast.error("Couldn't test the connection", (e as IpcError).message);
  } finally {
    if (mine === run) testing.value = false;
  }
}
async function copyLink(item: ItemSummary, withPassword: boolean): Promise<void> {
  try {
    if (!withPassword) {
      await copyWithToast(await dbLink(item.id), { title: "Copied the link", detail: "Without the password." });
      return;
    }
    const seconds = await dbCopyLink(item.id);
    toast.success("Copied the link with the password", seconds ? `It leaves the clipboard in ${seconds} seconds.` : undefined);
  } catch (e) {
    toast.error("Couldn't copy the link", (e as IpcError).message);
  }
}
async function duplicate(item: ItemSummary): Promise<void> {
  await toastOnError("Couldn't duplicate the connection", async () => {
    selected.value = await vaultDuplicateItem(item.id);
  });
}
async function remove(item: ItemSummary): Promise<void> {
  const yes = await ask({
    title: `Move ${item.name} to the trash?`,
    body: "Only the connection goes, not the database. It can be restored from the vault's trash.",
    confirmLabel: "Move to the trash",
    tone: "danger",
  });
  if (!yes) return;
  await toastOnError("Couldn't move it to the trash", async () => {
    const ws = openWorkspaces.value.find((w) => w.id === item.id);
    if (ws) await disconnect(ws);
    await vaultTrashItems([item.id]);
    toast.success(`Moved ${item.name} to the trash`, undefined, 6000, { label: "Undo", run: () => void vaultRestoreItems([item.id]) });
  });
}
const facts = computed(() => {
  const i = current.value;
  if (!i) return [];
  return [
    ["Engine", i.engine ? ENGINES[i.engine].label : ""],
    [i.engine === "sqlite" ? "File" : "Address", i.detail],
    ["Through", i.via ? (items.value.find((other) => other.id === i.via)?.name ?? "An SSH server that is gone") : ""],
    ["Project", projectOf(i)],
    ["Folder", i.folder],
    ["Tags", i.tags.join(", ")],
    ["Last opened", i.last_used_at ? humaniseAgo(i.last_used_at) : "Never"],
  ].filter(([, v]) => v) as [string, string][];
});
const TOOL = "h-[34px] gap-1.5 px-3 text-[13px] font-semibold";
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader title="Databases">
      <template v-if="open" #actions>
        <JobsMenu />
        <Button variant="outline" size="sm" @click="editing = { id: null }"><Plus /> New connection</Button>
      </template>
    </PageHeader>
    <VaultGate>
      <EmptyState
        v-if="!all.length && !running.length"
        page
        :icon="Database"
        title="No databases yet"
        description="Add a MySQL, MariaDB, PostgreSQL, SQLite or Redis connection. You can paste its URL, or the .env of a Laravel project."
      >
        <Button @click="editing = { id: null }"><Plus /> New connection</Button>
      </EmptyState>
      <div v-else class="flex min-h-0 flex-1">
        <section class="flex w-[340px] shrink-0 flex-col border-r xl:w-[400px]" aria-label="Connections">
          <div class="space-y-2.5 border-b px-4 py-3">
            <div class="relative">
              <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
              <Input ref="search" v-model="text" class="h-8 bg-card pl-8 pr-8 text-[13px]" placeholder="Search connections" aria-label="Search connections" spellcheck="false" @keydown="onListKey" />
              <button v-if="text" type="button" class="absolute right-0 top-0 grid size-8 place-items-center text-muted-foreground hover:text-foreground" aria-label="Clear the search" @click="text = ''"><X class="size-3.5" /></button>
            </div>
            <FilterChips v-if="chips.length" v-model="environment" :chips="chips" label="Environment" />
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto pb-4 outline-none" tabindex="0" aria-label="Connections" role="listbox" @keydown="onListKey">
            <div v-if="services.length && !text && !environment" class="border-b pb-2">
              <h3 class="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.6px] text-faint">On this computer</h3>
              <button
                v-for="s in services"
                :key="s.id"
                type="button"
                class="flex h-11 w-full items-center gap-3 px-4 text-left hover:bg-muted disabled:opacity-60 disabled:hover:bg-transparent"
                :disabled="!s.running"
                :title="s.running ? `Open ${s.label}` : 'Start it in Services first'"
                @click="openLocalDatabase({ engine: s.engine, port: s.port })"
              >
                <EngineMark :engine="s.engine" class="size-7 text-[11px]" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[13.5px] font-medium leading-tight">{{ s.label }}</span>
                  <span class="block truncate font-mono text-[11.5px] leading-tight text-muted-foreground">{{ s.version }}, port {{ s.port }}</span>
                </span>
                <span class="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span :class="cn('size-2', isOpen(localId(s.engine, s.port)) || s.running ? 'bg-live' : 'bg-faint/50')" aria-hidden="true" />
                  {{ isOpen(localId(s.engine, s.port)) ? "Open" : s.running ? "Running" : "Stopped" }}
                </span>
              </button>
            </div>
            <div v-if="lately.length" class="border-b pb-3">
              <h3 class="px-4 pb-1.5 pt-3 text-[11px] font-semibold uppercase tracking-[0.6px] text-faint">Recent</h3>
              <div class="flex flex-wrap gap-1.5 px-4">
                <button v-for="i in lately" :key="i.id" type="button" class="flex h-7 max-w-full items-center gap-1.5 border bg-card px-2 text-[12.5px] hover:border-foreground/40" :title="i.detail" @click="openDatabase({ itemId: i.id })">
                  <span :class="cn('size-2 shrink-0', ENVIRONMENT_TONE[i.environment])" aria-hidden="true" /><span class="truncate">{{ i.name }}</span>
                </button>
              </div>
            </div>
            <template v-for="g in shown" :key="g.id">
              <h3 class="px-4 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.6px] text-faint">{{ g.label }}</h3>
              <button
                v-for="i in g.items"
                :key="i.id"
                type="button"
                role="option"
                tabindex="-1"
                :data-connection="i.id"
                :aria-selected="current?.id === i.id"
                :class="cn('flex h-12 w-full items-center gap-3 px-4 text-left', current?.id === i.id ? 'bg-selected' : 'hover:bg-muted')"
                @click="selected = i.id"
                @dblclick="openDatabase({ itemId: i.id })"
              >
                <EngineMark :engine="i.engine ?? 'mysql'" :class="cn(current?.id === i.id && 'bg-card')" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[13.5px] font-medium leading-tight">{{ i.name }}</span>
                  <span class="mt-0.5 block truncate font-mono text-[11.5px] leading-tight text-muted-foreground">{{ i.detail }}</span>
                </span>
                <span class="flex shrink-0 flex-col items-end gap-1">
                  <EnvironmentMark :environment="i.environment" />
                  <span v-if="isOpen(i.id)" class="flex items-center gap-1.5 text-[11px] text-muted-foreground"><span class="size-1.5 bg-live" />Open</span>
                </span>
              </button>
            </template>
            <div v-if="!flat.length" class="px-6 py-10 text-center text-[13px]">
              <template v-if="all.length">
                <p class="font-medium">No connection matches</p>
                <button type="button" class="mt-1 font-medium text-brand hover:underline" @click="(text = ''), (environment = '')">Clear the search</button>
              </template>
              <template v-else>
                <p class="font-medium">No saved connections</p>
                <p class="mt-1 text-muted-foreground">Those you add are kept in the vault.</p>
              </template>
            </div>
          </div>
        </section>

        <section v-if="current" class="min-w-0 flex-1 overflow-y-auto bg-card" aria-label="Connection" data-testid="connection-detail">
          <div class="max-w-[720px] px-7 py-6">
            <div class="flex items-start gap-4">
              <EngineMark :engine="current.engine ?? 'mysql'" class="size-11 text-[15px]" />
              <div class="min-w-0 flex-1">
                <h2 class="selectable break-words font-display text-[22px] font-bold leading-tight tracking-tight">{{ current.name }}</h2>
                <div class="mt-1.5 flex items-center gap-2.5 text-[13px] text-muted-foreground">
                  <EnvironmentMark :environment="current.environment" />
                  <span>{{ current.engine ? ENGINES[current.engine].label : "" }}</span>
                </div>
              </div>
              <Button variant="ghost" class="size-8 p-0" :title="current.favorite ? 'Remove from favourites' : 'Add to favourites'" :aria-label="current.favorite ? 'Remove from favourites' : 'Add to favourites'" :aria-pressed="current.favorite" @click="vaultSetFavorite(current.id, !current.favorite)">
                <Star :class="current.favorite && 'fill-current text-brand'" />
              </Button>
            </div>
            <div class="mt-5 flex flex-wrap items-center gap-2">
              <Button :class="TOOL" @click="openDatabase({ itemId: current.id })">{{ isOpen(current.id) ? "Go to it" : "Open" }}</Button>
              <Button variant="outline" :class="TOOL" :disabled="testing" @click="test(current)">Test connection</Button>
              <Button variant="outline" :class="TOOL" @click="editing = { id: current.id }"><Pencil /> Edit</Button>
              <DropdownMenu>
                <DropdownMenuTrigger as-child><Button variant="outline" class="size-[34px] p-0" aria-label="More" title="More"><Ellipsis /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="start" class="min-w-[220px]">
                  <DropdownMenuItem @select="copyLink(current, false)"><Copy class="size-3.5" /> Copy the link</DropdownMenuItem>
                  <DropdownMenuItem v-if="current.engine !== 'sqlite'" @select="copyLink(current, true)"><Copy class="size-3.5" /> Copy it with the password</DropdownMenuItem>
                  <DropdownMenuItem @select="duplicate(current)"><Files class="size-3.5" /> Duplicate</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem class="text-destructive" @select="remove(current)"><Trash2 class="size-3.5" /> Move to the trash</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <TestReport v-if="testing || report" class="mt-5" :report="report" :busy="testing" :sqlite="current.engine === 'sqlite'" :ssh-id="sshId" @go-to-ssh="router.push" />
            <dl class="mt-6 border">
              <div v-for="[label, value] in facts" :key="label" class="grid min-h-10 grid-cols-[130px_minmax(0,1fr)] items-center gap-3 border-b px-4 py-2 text-[13px] last:border-b-0">
                <dt class="text-muted-foreground">{{ label }}</dt>
                <dd :class="cn('selectable break-words', (label === 'Address' || label === 'File') && 'font-mono text-[12.5px]')">{{ value }}</dd>
              </div>
            </dl>
          </div>
        </section>
        <EmptyState v-else page :icon="Database" title="No connection chosen" description="Open one of this computer's databases on the left, or save a connection to a server.">
          <Button variant="outline" @click="editing = { id: null }"><Plus /> New connection</Button>
        </EmptyState>
      </div>
    </VaultGate>
    <ConnectionDialog v-if="editing" :item-id="editing.id" :project-id="current?.project_id ?? null" @close="editing = null" @saved="onSaved" />
    <AskDialog />
  </div>
</template>
