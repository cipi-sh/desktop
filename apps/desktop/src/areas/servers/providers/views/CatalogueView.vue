<script setup lang="ts">
import { ArrowLeft, Search } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import Input from "@/components/ui/Input.vue";
import { useToast } from "@/composables/useToast";

import { count } from "../../lib/format";
import type { Account, Connector } from "../api";
import AccountDialog from "../components/AccountDialog.vue";
import ProvidersReady from "../components/ProvidersReady.vue";
import { accountState, CATEGORIES, finds, iconOf, isIn } from "../lib/look";
import { useProviders } from "../store";

/** Every provider there is a connector for. Choosing one asks for its credentials. */
const { catalog, accounts } = useProviders();
const router = useRouter();

const CATEGORY_KEY = "cipi.providers.category";
const typed = ref("");
const category = ref(localStorage.getItem(CATEGORY_KEY) ?? "all");
function choose(next: string): void {
  category.value = next;
  localStorage.setItem(CATEGORY_KEY, next);
}

const found = computed(() => (catalog.value ?? []).filter((c) => finds(c, typed.value.trim())));
const chips = computed(() => [
  { key: "all", label: "All", count: found.value.length },
  ...CATEGORIES.map(({ key, label }) => ({ key, label, count: found.value.filter((c) => isIn(c, key)).length })),
]);
const groups = computed(() =>
  CATEGORIES.filter(({ key }) => category.value === "all" || category.value === key)
    .map(({ key, label }) => ({ key, label, connectors: found.value.filter((c) => (category.value === "all" ? c.category === key : isIn(c, key))) }))
    .filter((g) => g.connectors.length),
);
const accountsOf = (connector: Connector): number => accounts.value.filter((a) => a.connector === connector.key).length;

const search = ref<InstanceType<typeof Input> | null>(null);
watch(search, (field) => field?.focus(), { flush: "post", immediate: true });

const chosen = ref<Connector | null>(null);
const asking = ref(false);
function connect(connector: Connector): void {
  chosen.value = connector;
  asking.value = true;
}
/** The Suite page asks for one by its key. */
const route = useRoute();
const wanted = route.query.connect;
if (typeof wanted === "string") {
  const stop = watch(catalog, (all) => {
    if (!all) return;
    void nextTick(() => stop());
    const connector = all.find((c) => c.key === wanted);
    if (connector) connect(connector);
    else useToast().info("This build has no connector for it yet", "Update Cipi Desktop to connect it.");
  }, { immediate: true });
}
function saved(account: Account): void {
  useToast().success(`${account.name} connected`, accountState(account).detail || undefined);
  void router.push(`/servers/providers/${account.id}`);
}
function connectOnly(): void {
  const only = groups.value.flatMap((g) => g.connectors);
  if (typed.value.trim() && only[0] && new Set(only.map((c) => c.key)).size === 1) connect(only[0]);
}
</script>

<template>
  <div class="flex h-full flex-col">
    <PageHeader title="Add a provider" />
    <ProvidersReady>
      <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto w-full max-w-[1120px] px-6 pb-16 pt-5">
          <RouterLink to="/servers/providers" class="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"><ArrowLeft class="size-3.5" /> Providers</RouterLink>
          <div class="mt-4 flex flex-col gap-3">
            <div class="relative w-full max-w-md">
              <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
              <Input ref="search" v-model="typed" class="pl-9" placeholder="Find a provider, or what it does: DNS, buckets, firewall" aria-label="Find a provider" @keydown.enter.prevent="connectOnly" />
            </div>
            <FilterChips :model-value="category" :chips="chips" label="Kinds of providers" @update:model-value="choose" />
          </div>

          <section v-for="group in groups" :key="group.key" class="mt-7">
            <h3 class="mb-3 font-display text-[15px] font-semibold">{{ group.label }}</h3>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <button
                v-for="connector in group.connectors"
                :key="connector.key"
                type="button"
                class="group flex min-w-0 items-start gap-3.5 border bg-card p-4 text-left transition-colors hover:border-foreground/30 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                :data-connector="connector.key"
                @click="connect(connector)"
              >
                <span class="grid size-9 shrink-0 place-items-center border bg-background text-muted-foreground group-hover:text-foreground"><component :is="iconOf(connector.icon)" class="size-4" aria-hidden="true" /></span>
                <span class="min-w-0 flex-1">
                  <span class="flex items-baseline gap-2">
                    <span class="truncate text-sm font-semibold">{{ connector.label }}</span>
                    <span v-if="accountsOf(connector)" class="ml-auto shrink-0 text-xs text-muted-foreground">{{ count(accountsOf(connector), "account") }}</span>
                  </span>
                  <span class="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground" :title="connector.also_in[group.key] ?? connector.description">{{ connector.also_in[group.key] ?? connector.description }}</span>
                </span>
              </button>
            </div>
          </section>

          <div v-if="!groups.length" class="mt-7 border border-dashed px-6 py-10 text-center">
            <p class="text-sm font-medium">No provider matches “{{ typed.trim() }}”</p>
            <p class="mt-1 text-[13px] text-muted-foreground">
              Try what it does instead of its name{{ category === "all" ? "" : ", or look in every kind" }}.
              <button v-if="category !== 'all'" type="button" class="font-medium text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" @click="choose('all')">Show all kinds</button>
            </p>
          </div>
        </div>
      </div>
    </ProvidersReady>
    <AccountDialog v-if="chosen" v-model:open="asking" :connector="chosen" :account="null" @saved="saved" />
  </div>
</template>
