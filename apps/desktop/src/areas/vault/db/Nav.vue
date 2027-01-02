<script setup lang="ts">
import { Plus, Unplug } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import NavPanel from "@/components/shell/NavPanel.vue";
import Button from "@/components/ui/Button.vue";

import type { ItemSummary } from "../api";
import ConnectionNavRow from "../components/ConnectionNavRow.vue";
import LockButton from "../components/LockButton.vue";
import NavSearch from "../components/NavSearch.vue";
import { onRowKeys } from "../navRows";
import { useVault } from "../useVault";
import { groups } from "./connections";
import EngineMark from "./EngineMark.vue";
import { ENGINES, localId } from "./engines";
import { query, select, selected, wanted } from "./listState";
import { useLocalDatabases, type LocalDatabase } from "./local";
import { openDatabase, openLocalDatabase, workspacePath } from "./open";
import { disconnect, openWorkspaces } from "./workspace";

/** The databases: those of this computer, which need no password, then every
 *  saved connection under its project. One click shows a connection, a double
 *  click or Enter opens it. */
const route = useRoute();
const router = useRouter();
const { items, projects, open } = useVault();
const { services } = useLocalDatabases();

const local = computed(() =>
  services.value.filter((s) => !query.value || `${s.label} local this computer ${s.port}`.toLowerCase().includes(query.value.trim().toLowerCase())),
);
const shown = computed(() => groups(items.value, projects.value, { text: query.value, environment: "" }));
const here = computed(() => (route.name === "database" ? String(route.params.id) : ""));
const isOpen = (id: string): boolean => openWorkspaces.value.some((w) => w.id === id && w.state === "open");
const active = (id: string): boolean => (here.value ? here.value === id : selected.value === id);

/** An open one is gone back to; the others are only shown, so that looking at
 *  production does not connect to it. */
function choose(item: ItemSummary): void {
  select(item.id);
  void router.push(isOpen(item.id) ? workspacePath(item.id) : "/databases");
}
function chooseLocal(s: LocalDatabase): void {
  if (s.running || isOpen(localId(s.engine, s.port))) void openLocalDatabase({ engine: s.engine, port: s.port });
  else void router.push("/services");
}
function close(id: string): void {
  const ws = openWorkspaces.value.find((w) => w.id === id);
  if (!ws) return;
  if (here.value === id) void router.push("/databases");
  void disconnect(ws);
}
function openFirst(): void {
  const first = shown.value[0]?.items[0];
  if (query.value && first) void openDatabase({ itemId: first.id });
}

const search = ref<InstanceType<typeof NavSearch> | null>(null);
watch(wanted, () => void nextTick(() => search.value?.focus()));
const MINI = "size-7 text-muted-foreground hover:text-foreground";
</script>

<template>
  <NavPanel title="Databases" wide>
    <template #header-end>
      <span class="-mr-2 flex">
        <LockButton />
        <Button
          v-if="open"
          variant="ghost"
          size="icon"
          class="size-8 text-muted-foreground"
          aria-label="New connection"
          title="New connection"
          @click="router.push('/databases?new=1')"
          ><Plus
        /></Button>
      </span>
    </template>
    <template #search>
      <NavSearch ref="search" v-model="query" placeholder="Search databases" label="Search the databases" @enter="openFirst" />
    </template>

    <div @keydown="onRowKeys">
      <section v-if="local.length" aria-label="On this computer" data-testid="db-local">
        <p class="eyebrow px-5 pb-1.5 pt-4">On this computer</p>
        <ConnectionNavRow
          v-for="s in local"
          :key="s.id"
          :name="s.label"
          :detail="s.running ? `${s.version}, port ${s.port}` : 'Stopped'"
          :active="active(localId(s.engine, s.port))"
          :live="isOpen(localId(s.engine, s.port))"
          :title="s.running ? `Open ${s.label}` : `${s.label} is stopped. Start it in Services.`"
          @select="chooseLocal(s)"
          @open="chooseLocal(s)"
        >
          <template #mark><EngineMark :engine="s.engine" :class="['size-7 text-[11px]', !s.running && 'opacity-50']" /></template>
          <template #actions>
            <Button v-if="isOpen(localId(s.engine, s.port))" variant="ghost" size="icon" :class="MINI" aria-label="Disconnect" title="Disconnect" @click="close(localId(s.engine, s.port))"><Unplug class="!size-3.5" /></Button>
            <Button v-else-if="!s.running" size="sm" variant="outline" class="h-7 px-2.5 text-xs" @click="router.push('/services')">Services</Button>
          </template>
        </ConnectionNavRow>
      </section>

      <section v-for="g in open ? shown : []" :key="g.id" :aria-label="g.label" data-testid="db-group">
        <p class="eyebrow flex items-center px-5 pb-1.5 pt-4">
          <span class="min-w-0 flex-1 truncate">{{ g.label }}</span>
          <span class="font-mono text-[11px] font-normal tabular-nums text-faint">{{ g.items.length }}</span>
        </p>
        <ConnectionNavRow
          v-for="i in g.items"
          :key="i.id"
          :data-connection="i.id"
          :name="i.name"
          :detail="i.detail"
          :environment="i.environment"
          :active="active(i.id)"
          :live="isOpen(i.id)"
          :title="`${i.name}\n${i.engine ? ENGINES[i.engine].label : ''} ${i.detail}`"
          @select="choose(i)"
          @open="openDatabase({ itemId: i.id })"
        >
          <template #mark><EngineMark :engine="i.engine ?? 'mysql'" class="size-7 text-[11px]" /></template>
          <template #actions>
            <Button v-if="isOpen(i.id)" variant="ghost" size="icon" :class="MINI" :aria-label="`Disconnect from ${i.name}`" title="Disconnect" @click="close(i.id)"><Unplug class="!size-3.5" /></Button>
            <Button v-else size="sm" class="h-7 px-2.5 text-xs" :aria-label="`Open ${i.name}`" @click="openDatabase({ itemId: i.id })">Open</Button>
          </template>
        </ConnectionNavRow>
      </section>

      <p v-if="open && query && !shown.length && !local.length" class="px-5 pt-5 text-[13px] text-muted-foreground">
        No database matches. Search by name, address, project or engine.
      </p>
    </div>
  </NavPanel>
</template>
