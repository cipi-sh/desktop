<script setup lang="ts">
import { CloudCog, ExternalLink, Pencil, Plus, RefreshCw, Unplug } from "lucide-vue-next";
import { computed, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import { useToast } from "@/composables/useToast";

import { ago, count } from "../../lib/format";
import DataTable from "../../ui/DataTable.vue";
import RowMenu, { type RowAction } from "../../ui/RowMenu.vue";
import Status from "../../ui/Status.vue";
import type { Account } from "../api";
import AccountDialog from "../components/AccountDialog.vue";
import ProvidersReady from "../components/ProvidersReady.vue";
import { disconnect } from "../lib/disconnect";
import { accountState, CATEGORIES, iconOf } from "../lib/look";
import { problemOf } from "../lib/problem";
import { useProviders } from "../store";

/** The accounts at providers, by what the providers are for. */
const { catalog, accounts, problem, connectorOf, verify } = useProviders();
const router = useRouter();
const toast = useToast();

const ready = computed(() => catalog.value !== null);
const kindOf = (account: Account): { key: string; label: string } => {
  const key = connectorOf(account.connector)?.category;
  return CATEGORIES.find((c) => c.key === key) ?? { key: "", label: "" };
};
/** By kind, in the order of the catalogue; the store has them by provider. */
const rows = computed(() => {
  const place = (a: Account): number => CATEGORIES.findIndex((c) => c.key === kindOf(a).key);
  return [...accounts.value].sort((a, b) => place(a) - place(b));
});
const refused = computed(() => accounts.value.filter((a) => accountState(a).tone === "bad"));

const checking = ref<ReadonlySet<string>>(new Set());
const mark = (id: string, on: boolean): void => {
  const next = new Set(checking.value);
  if (on) next.add(id);
  else next.delete(id);
  checking.value = next;
};

async function check(account: Account, quiet = false): Promise<void> {
  mark(account.id, true);
  try {
    const now = await verify(account.id);
    if (!quiet && now.healthy) toast.success(`${account.name} works`, accountState(now).detail || undefined);
  } catch (e) {
    toast.error(`${account.name} could not be checked`, problemOf(e).message);
  } finally {
    mark(account.id, false);
  }
}
const checkAll = (): Promise<unknown> => Promise.all(accounts.value.map((account) => check(account, true)));

const editing = ref<Account | null>(null);
const editOpen = ref(false);
const edited = computed(() => (editing.value ? connectorOf(editing.value.connector) : undefined));
function edit(account: Account): void {
  editing.value = account;
  editOpen.value = true;
}

const pathOf = (account: Account): string => `/servers/providers/${account.id}`;
const actionsOf = (account: Account): RowAction[] => [
  { label: "Open", icon: ExternalLink, run: () => void router.push(pathOf(account)) },
  { label: "Check again", icon: RefreshCw, run: () => void check(account) },
  { label: "Edit", icon: Pencil, run: () => edit(account) },
  { label: "Disconnect", icon: Unplug, danger: true, run: () => void disconnect(account) },
];
const COLUMNS = [
  { key: "name", label: "Account", class: "max-w-[240px]" },
  { key: "connector", label: "Provider", class: "max-w-[200px]" },
  { key: "kind", label: "For", from: "xl" as const, class: "whitespace-nowrap" },
  { key: "status", label: "Status", class: "w-[36%] max-w-[320px]" },
  { key: "checked", label: "Checked", from: "lg" as const, class: "whitespace-nowrap" },
  { key: "actions", label: "", align: "right" as const, class: "w-px" },
];
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Providers">
      <template v-if="ready && accounts.length" #actions>
        <Button variant="ghost" size="icon" class="size-8" :disabled="checking.size > 0" aria-label="Check every account again" title="Check every account again" @click="checkAll">
          <RefreshCw :class="checking.size > 0 ? 'animate-spin' : ''" />
        </Button>
        <Button size="sm" @click="router.push('/servers/providers/add')"><Plus /> Add provider</Button>
      </template>
    </PageHeader>

    <ProvidersReady>
      <EmptyState
        v-if="!accounts.length"
        page
        :icon="CloudCog"
        title="Bring your providers here"
        description="Point a domain at a server, open a firewall, restart a machine or make a key for a bucket without leaving Cipi. Connect Cloudflare, Hetzner, AWS and others with a token of yours: it stays in the keychain of this computer."
      >
        <div class="flex flex-wrap justify-center gap-2">
          <Button @click="router.push('/servers/providers/add')"><Plus /> Add a provider</Button>
        </div>
      </EmptyState>
      <div v-else class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto w-full max-w-[1120px] space-y-5 px-6 pb-16 pt-6">
          <InfoBanner v-if="problem" variant="destructive">{{ problem.message }}</InfoBanner>
          <InfoBanner v-if="refused.length" variant="warning">
            {{ refused.length === 1 ? `${refused[0]?.name} was refused` : `${count(refused.length, "account")} were refused` }} when last checked. Edit {{ refused.length === 1 ? "it" : "them" }} to enter new credentials.
          </InfoBanner>
          <div class="border bg-card">
            <DataTable :rows="rows" :columns="COLUMNS" :row-key="(a) => a.id" label="Accounts">
              <template #name="{ row }">
                <RouterLink :to="pathOf(row)" class="block truncate font-medium underline-offset-4 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">{{ row.name }}</RouterLink>
              </template>
              <template #connector="{ row }">
                <span class="flex min-w-0 items-center gap-2 text-muted-foreground">
                  <component :is="iconOf(connectorOf(row.connector)?.icon ?? '')" class="size-4 shrink-0" aria-hidden="true" />
                  <span class="truncate">{{ connectorOf(row.connector)?.label ?? row.connector }}</span>
                </span>
              </template>
              <template #kind="{ row }"><span class="text-muted-foreground">{{ kindOf(row).label }}</span></template>
              <template #status="{ row }">
                <span class="flex min-w-0 items-baseline gap-2.5" :title="accountState(row).detail">
                  <Status :tone="accountState(row).tone" :busy="checking.has(row.id)" class="shrink-0">{{ accountState(row).word }}</Status>
                  <span class="min-w-0 truncate text-xs text-muted-foreground">{{ accountState(row).detail }}</span>
                </span>
              </template>
              <template #checked="{ row }"><span class="text-muted-foreground">{{ ago(row.checked_at) }}</span></template>
              <template #actions="{ row }"><RowMenu :name="row.name" :actions="actionsOf(row)" :busy="checking.has(row.id)" /></template>
            </DataTable>
          </div>
        </div>
      </div>
    </ProvidersReady>
    <AccountDialog v-if="editing && edited" v-model:open="editOpen" :connector="edited" :account="editing" @saved="toast.success(`${$event.name} saved`)" />
  </div>
</template>
