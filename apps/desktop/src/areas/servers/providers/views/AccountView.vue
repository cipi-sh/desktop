<script setup lang="ts">
import { BookOpen, ChevronRight, CloudOff, Pencil, RefreshCw, Search, Unplug } from "lucide-vue-next";
import { computed, onMounted, reactive, ref, shallowRef, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { openInBrowser } from "@/ipc/client";

import { count } from "../../lib/format";
import { confirm } from "../../ui/confirm";
import PageTabs from "../../ui/PageTabs.vue";
import RowMenu from "../../ui/RowMenu.vue";
import { useServers } from "../../useServers";
import { askOptions, askRun, type Account, type Action, type Opened, type Outcome, type Place, type Row, type Section } from "../api";
import AccountDialog from "../components/AccountDialog.vue";
import ActionDialog from "../components/ActionDialog.vue";
import ProvidersReady from "../components/ProvidersReady.vue";
import ResultDialog from "../components/ResultDialog.vue";
import RowDetails from "../components/RowDetails.vue";
import SectionFacts from "../components/SectionFacts.vue";
import SectionList from "../components/SectionList.vue";
import SectionNav from "../components/SectionNav.vue";
import { disconnect } from "../lib/disconnect";
import { forgetListings } from "../lib/listings";
import { accountState, iconOf, isIrreversible, nameAmong, nameOfRow, plainBadges } from "../lib/look";
import { problemOf } from "../lib/problem";
import { questionFor } from "../lib/questions";
import { useResults } from "../lib/running";
import { useChoices } from "../lib/useChoices";
import { useListing, type Target } from "../lib/useListing";
import { keepScope, lastSection, leaveAt, scopeOf, visitOf } from "../lib/visits";
import { useProviders } from "../store";

/**
 * The page of an account, drawn from what its connector describes: sections
 * with their lists or facts, what can be done with a row or with the whole
 * list, and lists below a row (the records of a zone). No provider is known
 * here by name.
 */
const route = useRoute();
const router = useRouter();
const toast = useToast();
const { catalog, state, accounts, connectorOf, sectionsOf, verify, shareServers } = useProviders();
const results = useResults();
const { servers } = useServers();

const account = computed(() => accounts.value.find((a) => a.id === route.params.account) ?? null);
const connector = computed(() => (account.value ? connectorOf(account.value.connector) : undefined));
const siblings = computed(() => accounts.value.filter((a) => a.connector === account.value?.connector));
/** With several accounts the name is in the list to choose from. */
const title = computed(() => (siblings.value.length > 1 ? label.value : (account.value?.name ?? "Provider")));
const label = computed(() => connector.value?.label ?? account.value?.connector ?? "");

const sections = shallowRef<Section[] | null>(null);
const sectionsProblem = ref<string | null>(null);
async function readSections(): Promise<void> {
  const key = connector.value?.key;
  if (!key) return;
  sectionsProblem.value = null;
  try {
    const found = await sectionsOf(key);
    if (connector.value?.key === key) sections.value = found;
  } catch (e) {
    sectionsProblem.value = problemOf(e).message;
  }
}
watch(
  () => connector.value?.key,
  () => {
    sections.value = null;
    void readSections();
  },
  { immediate: true },
);

const top = computed(() => (sections.value ?? []).filter((s) => s.parent === null));
const scope = computed(() => scopeOf(route.query.in));
const section = computed(() => {
  const wanted = sections.value?.find((s) => s.key === route.params.section);
  return wanted && (wanted.parent === null || scope.value) ? wanted : null;
});
const parent = computed(() => sections.value?.find((s) => s.key === section.value?.parent) ?? null);
const within = computed(() => {
  const by = section.value?.parent_label;
  return by ? (scope.value?.[by] ?? "") : "";
});
const crowded = computed(() => top.value.length > 6 || top.value.some((s) => s.group !== null));

const pathOf = (id: string, key: string): string => `/servers/providers/${id}/${key}`;
const go = (key: string): void => void router.push(pathOf(String(route.params.account), key));
watch(
  [sections, section, account],
  () => {
    if (!account.value || !sections.value?.length) return;
    if (section.value) {
      leaveAt(account.value.id, section.value.parent ?? section.value.key);
      return;
    }
    const asked = sections.value.find((s) => s.key === route.params.section);
    const next = asked?.parent ?? lastSection(account.value.id);
    const known = top.value.find((s) => s.key === next) ?? top.value[0];
    if (known) void router.replace(pathOf(account.value.id, known.key));
  },
  { immediate: true },
);

const visit = computed(() => (account.value && section.value ? reactive(visitOf(account.value.id, section.value)) : null));
const context = computed(() => ({ ...visit.value?.filters, ...(section.value?.parent ? scope.value : {}) }));
/** The connectors hear of the servers before a list is read: an address that is
 *  one of theirs says so. */
const introduced = ref(false);
onMounted(() => shareServers().finally(() => (introduced.value = true)));
watch(servers, () => void shareServers());

const target = computed<Target | null>(() =>
  introduced.value && catalog.value && account.value && section.value ? { account: account.value.id, section: section.value.key, context: context.value } : null,
);
const list = useListing(target);

watch(results.finished, () => void list.refresh());

const choices = useChoices((field) =>
  askOptions(account.value?.id ?? "", { section: section.value?.key ?? "", action: "filters", toolbar: false, row: null, context: context.value }, field.name),
);
watch(
  () => [account.value?.id, section.value?.key],
  () => {
    if (section.value && account.value) choices.load(section.value.filters);
  },
  { immediate: true },
);
function filterOptions(field: Section["filters"][number]): { value: string; label: string }[] {
  const { options } = choices.of(field);
  const all = options.some((o) => o.value === "") ? options : [{ value: "", label: field.help ?? "All" }, ...options];
  return all.map((o) => ({ value: o.value, label: `${field.label}: ${o.label}` }));
}

const refused = computed(() => account.value !== null && accountState(account.value).tone === "bad");
/** There is nothing to show, not even something older. */
const unread = computed(() => list.listing.value === null && list.problem.value !== null);
const rows = computed(() => (list.listing.value?.kind === "table" ? list.listing.value.rows : []));
const found = computed(() => {
  const wanted = visit.value?.search.trim().toLowerCase() ?? "";
  return wanted ? rows.value.filter((row) => Object.values(row.cells).some((cell) => cell.text.toLowerCase().includes(wanted))) : rows.value;
});
const readAt = computed(() => (list.at.value ? new Date(list.at.value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : null));
const filtered = computed(() => section.value?.filters.some((f) => (visit.value?.filters[f.name] ?? "") !== "") ?? false);
const emptyText = computed(() => {
  if (visit.value?.search.trim()) return `Nothing here matches “${visit.value.search.trim()}”.`;
  if (filtered.value) return `Nothing at ${label.value} with these filters.`;
  const create = section.value?.toolbar.find((a) => a.primary);
  return create ? `Nothing here yet. “${create.label}” adds the first.` : "Nothing here yet.";
});

const busy = ref<ReadonlySet<string>>(new Set());
const mark = (id: string, on: boolean): void => {
  const next = new Set(busy.value);
  if (on) next.add(id);
  else next.delete(id);
  busy.value = next;
};

const openedId = ref<string | null>(null);
const opened = computed(() => rows.value.find((r) => r.id === openedId.value) ?? null);
watch(
  () => [account.value?.id, section.value?.key, route.query.in],
  () => (openedId.value = null),
);

interface OpenForm {
  account: string;
  action: Action;
  place: Place;
  about: string;
  typeName: string | null;
  run: (input: Record<string, unknown>) => Promise<string | null>;
}
const form = shallowRef<OpenForm | null>(null);
const comeBack = (to: Account): void => void router.push(`/servers/providers/${to.id}`);

const placeOf = (action: Action, row: Row | null): Place => ({
  section: section.value?.key ?? "",
  action: action.key,
  toolbar: row === null,
  row: row?.row ?? null,
  context: context.value,
});

async function perform(at: Account, action: Action, place: Place, row: Row | null, input: Record<string, unknown>): Promise<string | null> {
  const key = row?.id ?? `+${action.key}`;
  mark(key, true);
  try {
    const outcome = await askRun(at.id, place, input);
    if (action.opens) {
      const { opens, scope: handed } = outcome as Opened;
      await router.push({ path: pathOf(at.id, opens), query: { in: keepScope(handed) } });
      return null;
    }
    forgetListings(at.id);
    results.present(at, action.label, outcome as Outcome, comeBack);
    void list.changed();
    return null;
  } catch (e) {
    const problem = problemOf(e);
    const gone = problem.code === "refused" && /does not apply/.test(problem.message);
    if (gone || problem.code === "interrupted") {
      forgetListings(at.id);
      void list.refresh();
    }
    return gone ? "It has changed since the list was read, and this cannot be done with it now. The list is being read again." : problem.message;
  } finally {
    mark(key, false);
  }
}

async function start(action: Action, row: Row | null): Promise<void> {
  if (!account.value || !section.value) return;
  const at = account.value;
  const place = placeOf(action, row);
  const about = row ? nameAmong(section.value, row, rows.value) : "";
  const name = row ? nameOfRow(section.value, row) : "";
  if (!action.opens && action.fields.length) {
    form.value = {
      account: at.id,
      action,
      place,
      about,
      typeName: name && isIrreversible(section.value, action) ? name : null,
      run: (input) => perform(at, action, place, row, input),
    };
    return;
  }
  const question = action.opens ? null : questionFor(section.value, action, about, name);
  if (question && !(await confirm(question))) return;
  const failure = await perform(at, action, place, row, {});
  if (failure) toast.error(about ? `${action.label}: ${about}` : action.label, failure);
}

const editOpen = ref(false);
const checking = ref(false);
async function check(): Promise<void> {
  if (!account.value) return;
  checking.value = true;
  try {
    const now = await verify(account.value.id);
    if (now.healthy) toast.success(`${now.name} works`, accountState(now).detail || undefined);
  } catch (e) {
    toast.error("The account could not be checked", problemOf(e).message);
  } finally {
    checking.value = false;
  }
}
async function drop(): Promise<void> {
  if (account.value && (await disconnect(account.value))) await router.push("/servers/providers");
}
function saved(now: Account): void {
  toast.success(`${now.name} saved`);
  void list.refresh();
}
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader :title="title">
      <template v-if="catalog && account && connector" #actions>
        <Select v-if="siblings.length > 1" :model-value="account.id" class="max-w-40" :options="siblings.map((a) => ({ value: a.id, label: a.name }))" aria-label="Account" @update:model-value="router.push(`/servers/providers/${$event}`)" />
        <Button variant="ghost" size="icon" class="size-8" :disabled="list.busy.value" aria-label="Read again" title="Read again" @click="list.refresh()"><RefreshCw :class="list.busy.value ? 'animate-spin' : ''" /></Button>
        <RowMenu
          :name="account.name"
          :busy="checking"
          :actions="[
            { label: 'Check the credentials', icon: RefreshCw, run: check },
            { label: 'Edit account', icon: Pencil, run: () => (editOpen = true) },
            { label: `${connector.short} documentation`, icon: BookOpen, run: () => openInBrowser(connector?.docs ?? '') },
            { label: 'Disconnect', icon: Unplug, danger: true, run: drop },
          ]"
        />
      </template>
    </PageHeader>

    <ProvidersReady>
      <EmptyState v-if="state && !account" page :icon="CloudOff" title="This account is not connected any more" description="It was disconnected from this computer. Nothing changed at the provider.">
        <Button variant="outline" @click="router.push('/servers/providers')">Back to providers</Button>
      </EmptyState>
      <EmptyState v-else-if="sectionsProblem || !connector" page :icon="CloudOff" :title="connector ? 'The page could not be read' : `There is no connector for ${label} in this version`" :description="sectionsProblem ?? 'The account stays as it is. Another version of Cipi may bring the connector back.'">
        <Button v-if="connector" variant="outline" @click="readSections">Try again</Button>
      </EmptyState>
      <div v-else-if="!section || !visit || !account" class="grid flex-1 place-items-center" aria-busy="true"><Spinner class="size-5" /></div>

      <template v-else>
        <PageTabs v-if="!crowded && top.length > 1" :model-value="section.parent ?? section.key" :tabs="top.map((s) => ({ value: s.key, label: s.label }))" :label="`Sections of ${label}`" @update:model-value="go" />
        <div class="flex min-h-0 flex-1">
          <SectionNav v-if="crowded" :sections="top" :current="section.parent ?? section.key" :label="`Sections of ${label}`" @go="go" />
          <div class="scrollbar-slim min-w-0 flex-1 overflow-y-auto">
            <div class="mx-auto w-full max-w-[1120px] px-6 pb-16 pt-5">
              <InfoBanner v-if="refused && !unread" variant="warning" class="mb-5">
                <span class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span class="min-w-0">{{ label }} refused this account when last checked. {{ account.status }}</span>
                  <button type="button" class="font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" @click="editOpen = true">Edit account</button>
                </span>
              </InfoBanner>

              <header class="flex min-h-8 items-start gap-4">
                <div class="min-w-0 flex-1">
                  <h3 class="flex min-w-0 flex-wrap items-center gap-x-2 font-display text-[17px] font-semibold leading-8">
                    <template v-if="parent">
                      <RouterLink :to="pathOf(account.id, parent.key)" class="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">{{ parent.label }}</RouterLink>
                      <ChevronRight class="size-3.5 text-faint" aria-hidden="true" />
                      <template v-if="within"><span class="selectable min-w-0 truncate font-mono text-[14px] font-medium">{{ within }}</span><ChevronRight class="size-3.5 text-faint" aria-hidden="true" /></template>
                    </template>
                    {{ section.label }}
                  </h3>
                  <p v-if="section.description" class="max-w-[68ch] text-[13px] leading-relaxed text-muted-foreground">{{ section.description }}</p>
                </div>
                <div v-if="section.toolbar.length" class="flex shrink-0 flex-wrap items-center justify-end gap-2">
                  <Button v-for="action in section.toolbar" :key="action.key" size="sm" :variant="action.primary ? 'default' : 'outline'" :disabled="busy.has(`+${action.key}`)" @click="start(action, null)">
                    <Spinner v-if="busy.has(`+${action.key}`)" class="size-4" /><component :is="iconOf(action.icon)" v-else /> {{ action.label }}
                  </Button>
                </div>
              </header>

              <div v-if="section.kind === 'table' || section.filters.length" class="mt-4 flex flex-wrap items-center gap-2">
                <div v-if="section.kind === 'table'" class="relative w-56">
                  <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
                  <Input v-model="visit.search" class="h-8 pl-8 text-[13px]" placeholder="Find" :aria-label="`Find in ${section.label}`" />
                </div>
                <template v-for="field in section.filters" :key="field.name">
                  <Input v-if="field.type === 'text'" :model-value="visit.filters[field.name] ?? ''" class="h-8 w-52 text-[13px]" :placeholder="field.placeholder ?? field.label" :aria-label="field.label" @change="visit.filters[field.name] = ($event.target as HTMLInputElement).value" />
                  <Select v-else :model-value="visit.filters[field.name] ?? ''" class="max-w-56 text-[13px]" :disabled="choices.of(field).loading" :options="filterOptions(field)" :aria-label="field.label" @update:model-value="visit.filters[field.name] = $event" />
                </template>
                <span v-if="readAt" class="ml-auto text-xs text-muted-foreground">
                  <template v-if="section.kind === 'table'">{{ found.length === rows.length ? count(rows.length, "item") : `${found.length} of ${count(rows.length, "item")}` }}, </template>read at <span class="font-mono">{{ readAt }}</span>
                </span>
              </div>

              <InfoBanner v-if="list.problem.value && list.listing.value" variant="destructive" class="mt-4">{{ label }} did not answer, so this is what it said at {{ readAt }}. {{ list.problem.value.message }}</InfoBanner>
              <div class="mt-4">
                <div v-if="unread" class="flex flex-col items-center gap-3 border bg-card px-6 py-12 text-center">
                  <CloudOff class="size-6 text-muted-foreground" aria-hidden="true" />
                  <div>
                    <p class="text-sm font-medium">{{ section.label }} could not be read</p>
                    <p class="selectable mx-auto mt-1 max-w-[60ch] break-words text-[13px] leading-relaxed text-muted-foreground">{{ list.problem.value?.message }}</p>
                  </div>
                  <div class="flex gap-2">
                    <Button v-if="refused" variant="outline" size="sm" @click="editOpen = true"><Pencil /> Edit account</Button>
                    <Button variant="outline" size="sm" @click="list.refresh()">Try again</Button>
                  </div>
                </div>
                <div v-else-if="list.listing.value === null" class="grid h-56 place-items-center border bg-card" aria-busy="true"><div class="flex items-center gap-2.5 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Asking {{ label }}</div></div>
                <SectionFacts v-else-if="list.listing.value.kind === 'info'" :blocks="list.listing.value.info" />
                <SectionList v-else :section="section" :rows="found" :busy="busy" :empty="emptyText" @open="openedId = $event.id" @act="start" />
              </div>
            </div>
          </div>
        </div>
        <RowDetails :section="section" :row="opened" :plain="plainBadges(section, rows)" :busy="opened !== null && busy.has(opened.id)" @close="openedId = null" @act="opened && start($event, opened)" />
      </template>
    </ProvidersReady>

    <ActionDialog
      v-if="form"
      :account="form.account"
      :place="form.place"
      :action="form.action"
      :about="form.about"
      :type-name="form.typeName"
      :run="form.run"
      @close="form = null"
    />
    <AccountDialog v-if="connector && account" v-model:open="editOpen" :connector="connector" :account="account" @saved="saved" />
    <ResultDialog v-if="results.shown.value && results.shown.value.account.id === account?.id" :result="results.shown.value" :provider="label" @close="results.close()" @again="results.again(comeBack)" />
  </div>
</template>
