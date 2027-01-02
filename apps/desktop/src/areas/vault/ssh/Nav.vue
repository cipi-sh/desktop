<script setup lang="ts">
import { FingerprintIcon, FolderTree, KeyRound, Plus, SquareTerminal, X, Zap } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import Button from "@/components/ui/Button.vue";

import ConnectionNavRow from "../components/ConnectionNavRow.vue";
import LockButton from "../components/LockButton.vue";
import NavSearch from "../components/NavSearch.vue";
import { onRowKeys } from "../navRows";
import { useVault } from "../useVault";
import { address, parseAddress } from "./lib";
import { groupConnections, matchesConnection, savedAs } from "./list";
import { query, wanted } from "./listState";
import { openSsh, openSshAdHoc, sessionPath } from "./open";
import { condition, tabNames, useSessions } from "./sessions";
import { useSsh } from "./useSsh";

/** The servers: those open now, then every saved one under its project. One
 *  click shows a server, a double click or Enter connects to it. */
const route = useRoute();
const router = useRouter();
const { open } = useVault();
const { connections, keys, knownHosts, loading, projectName } = useSsh();
const { sessions, ofItem, close } = useSessions();

const found = computed(() => connections.value.filter((c) => matchesConnection(c, query.value, projectName(c.project_id))));
const groups = computed(() => groupConnections(found.value, projectName));
const names = computed(() => tabNames(sessions.value));
/** What is typed can be the address of a server that is not saved. */
const typed = computed(() => {
  const at = parseAddress(query.value);
  return at && !savedAs(connections.value, at) ? at : null;
});
const typedAddress = computed(() =>
  typed.value ? address({ host: typed.value.host, port: typed.value.port ?? 22, username: typed.value.username ?? "" }) : "",
);
const session = computed(() => (route.name === "ssh-session" ? String(route.params.key) : ""));
const shown = computed(() => (route.name === "ssh" ? String(route.params.id ?? "") : ""));

function connect(): void {
  if (typed.value) void openSshAdHoc(typed.value);
  else if (query.value && found.value[0]) void openSsh({ itemId: groups.value[0]!.items[0]!.id });
  else return;
  query.value = "";
}

const search = ref<InstanceType<typeof NavSearch> | null>(null);
watch(wanted, () => void nextTick(() => search.value?.focus()));

const MINI = "size-7 text-muted-foreground hover:text-foreground";
</script>

<template>
  <NavPanel title="SSH" wide>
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
          @click="router.push('/ssh/new')"
          ><Plus
        /></Button>
      </span>
    </template>
    <template v-if="open" #search>
      <NavSearch ref="search" v-model="query" placeholder="Search, or user@host" label="Search the servers, or type an address to connect to" @enter="connect" />
    </template>

    <div @keydown="onRowKeys">
      <button
        v-if="typed"
        type="button"
        data-nav-row
        data-testid="ssh-quick-connect"
        class="mx-3 mt-2 flex w-[calc(100%-1.5rem)] items-center gap-2 border border-brand/45 bg-selected px-2.5 py-2 text-left text-[13px]"
        @click="connect"
      >
        <Zap class="size-4 shrink-0 text-brand" aria-hidden="true" />
        <span class="min-w-0 flex-1">
          <span class="block text-[12px] text-muted-foreground">Connect without saving</span>
          <span class="block truncate font-mono text-[12.5px] font-semibold">{{ typedAddress }}</span>
        </span>
      </button>

      <section v-if="sessions.length && !query" aria-label="Open" data-testid="ssh-open">
        <p class="eyebrow px-5 pb-1.5 pt-4">Open</p>
        <ConnectionNavRow
          v-for="s in sessions"
          :key="s.key"
          :name="names.get(s.key) ?? s.name"
          :detail="s.address"
          :environment="s.environment"
          :active="session === s.key"
          @select="router.push(sessionPath(s.key))"
          @open="router.push(sessionPath(s.key))"
        >
          <template #mark><span :class="['size-2 shrink-0', condition(s).square]" :title="condition(s).word" /></template>
          <template #actions>
            <Button variant="ghost" size="icon" :class="MINI" :aria-label="`Disconnect from ${s.name}`" title="Disconnect" @click="close(s)"><X class="!size-3.5" /></Button>
          </template>
        </ConnectionNavRow>
      </section>

      <section v-for="g in open ? groups : []" :key="g.key" :aria-label="g.label" data-testid="ssh-group">
        <p class="eyebrow flex items-center px-5 pb-1.5 pt-4">
          <span class="min-w-0 flex-1 truncate">{{ g.label }}</span>
          <span class="font-mono text-[11px] font-normal tabular-nums text-faint">{{ g.items.length }}</span>
        </p>
        <ConnectionNavRow
          v-for="c in g.items"
          :key="c.id"
          :data-id="c.id"
          :name="c.name"
          :detail="address(c)"
          :environment="c.environment"
          :active="shown === c.id"
          :live="ofItem(c.id)?.state === 'open'"
          @select="router.push(`/ssh/${c.id}`)"
          @open="openSsh({ itemId: c.id })"
        >
          <template #mark><SquareTerminal class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /></template>
          <template #actions>
            <Button variant="ghost" size="icon" :class="MINI" :aria-label="`Browse the files of ${c.name}`" title="Files" @click="openSsh({ itemId: c.id, view: 'files' })"><FolderTree class="!size-3.5" /></Button>
            <Button size="sm" class="h-7 px-2.5 text-xs" :aria-label="`Open a terminal on ${c.name}`" @click="openSsh({ itemId: c.id })">Connect</Button>
          </template>
        </ConnectionNavRow>
      </section>

      <p v-if="open && !loading && query && !found.length && !typed" class="px-5 pt-5 text-[13px] text-muted-foreground">
        No server matches. Type user@host to connect without saving it.
      </p>
    </div>

    <template #footer>
      <NavGroup
        class="-mt-3"
        :items="[
          { to: '/ssh/keys', label: 'Keys', icon: KeyRound, count: keys.length },
          { to: '/ssh/known-hosts', label: 'Known hosts', icon: FingerprintIcon, count: knownHosts.length },
        ]"
      />
    </template>
  </NavPanel>
</template>
