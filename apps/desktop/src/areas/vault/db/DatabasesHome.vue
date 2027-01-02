<script setup lang="ts">
import { Link2, Plus } from "lucide-vue-next";
import { computed } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import { humaniseAgo } from "@/lib/utils";

import { pasteCipiLink } from "../cipiLink";
import { useVault } from "../useVault";
import EngineMark from "./EngineMark.vue";
import { localId } from "./engines";
import EnvironmentMark from "./EnvironmentMark.vue";
import { lastUsed } from "./connections";
import { useLocalDatabases } from "./local";
import { openDatabase, openLocalDatabase } from "./open";
import { openWorkspaces } from "./workspace";

/** The first page of Databases: what runs on this computer, ready to open, and
 *  the connections used last. */
defineEmits<{ create: [] }>();
const router = useRouter();
const { items } = useVault();
const { services, loading } = useLocalDatabases();

const recent = computed(() => lastUsed(items.value));
const saved = computed(() => items.value.filter((i) => i.kind === "database").length);
const isOpen = (id: string): boolean => openWorkspaces.value.some((w) => w.id === id && w.state === "open");
</script>

<template>
  <div class="mx-auto max-w-[720px] px-8 py-10">
    <h3 class="font-display text-2xl font-bold tracking-tight">Open a database</h3>
    <p class="mt-1.5 text-[13.5px] text-muted-foreground">
      Those of this computer open with one click. Save a connection to reach the others, also through SSH.
    </p>

    <section class="mt-7" aria-label="On this computer">
      <p class="eyebrow pb-2">On this computer</p>
      <ul v-if="services.length" class="grid gap-2 sm:grid-cols-2">
        <li v-for="s in services" :key="s.id">
          <button
            type="button"
            class="flex h-[60px] w-full items-center gap-3 border bg-card px-3.5 text-left hover:border-foreground/40"
            @click="s.running ? openLocalDatabase({ engine: s.engine, port: s.port }) : router.push('/services')"
          >
            <EngineMark :engine="s.engine" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13.5px] font-semibold leading-tight">{{ s.label }}</span>
              <span class="mt-0.5 block truncate font-mono text-xs text-muted-foreground">{{ s.version }}, port {{ s.port }}</span>
            </span>
            <span class="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span :class="['size-2', s.running ? 'bg-live' : 'bg-faint/50']" aria-hidden="true" />
              {{ isOpen(localId(s.engine, s.port)) ? "Open" : s.running ? "Running" : "Stopped" }}
            </span>
          </button>
        </li>
      </ul>
      <p v-else-if="!loading" class="text-[13px] text-muted-foreground">
        No database runs here yet.
        <button type="button" class="font-medium text-brand hover:underline" @click="router.push('/services')">Add one in Services</button>
      </p>
    </section>

    <section class="mt-8" aria-label="Saved connections">
      <p class="eyebrow pb-2">{{ recent.length ? "Used last" : "Saved connections" }}</p>
      <ul v-if="recent.length" class="border">
        <li v-for="i in recent" :key="i.id" class="border-b last:border-b-0">
          <button type="button" class="flex h-[52px] w-full items-center gap-3 px-3.5 text-left hover:bg-secondary" @click="openDatabase({ itemId: i.id })">
            <EngineMark :engine="i.engine ?? 'mysql'" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13.5px] font-semibold leading-tight">{{ i.name }}</span>
              <span class="mt-0.5 block truncate font-mono text-xs text-muted-foreground">{{ i.detail }}</span>
            </span>
            <EnvironmentMark :environment="i.environment" />
            <span class="w-24 shrink-0 text-right text-xs text-faint">{{ humaniseAgo(i.last_used_at!) }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="text-[13px] text-muted-foreground">
        {{ saved ? "Choose one in the sidebar. A double click opens it." : "MySQL, MariaDB, PostgreSQL, SQLite or Redis. Paste a URL, or the .env of a Laravel project." }}
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" @click="$emit('create')"><Plus /> New connection</Button>
        <Button variant="outline" @click="pasteCipiLink"><Link2 /> Paste a Cipi link</Button>
      </div>
    </section>
  </div>
</template>
