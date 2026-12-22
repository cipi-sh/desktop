<script setup lang="ts">
import { ArrowUpCircle, Download, Search, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import FilterChips from "@/components/ui/FilterChips.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { segment } from "../../api";
import Remote from "../../ui/Remote.vue";
import RowMenu from "../../ui/RowMenu.vue";
import Section from "../../ui/Section.vue";
import Status, { type Tone } from "../../ui/Status.vue";
import { useActions, useServerData } from "../../useServer";

interface Package {
  id: string;
  description?: string;
  /** `tools`, or `libraries` for software an app brings itself. */
  kind?: string;
  /** `ubuntu`, or `upstream`: a release Cipi pins by version and checksum. */
  source?: string;
  version?: string | null;
  installed_version?: string | null;
  installed: boolean;
  partial?: boolean;
  outdated?: boolean;
  binaries?: string[];
  packages?: string[];
  missing?: string[];
}

const packages = useServerData("packages", (api) => api.get<Package[]>("/packages"));
const { run, isBusy } = useActions();

const filter = ref("");
const show = ref<"all" | "installed" | "available">("all");
const all = computed(() => packages.data.value ?? []);
const here = (p: Package): boolean => p.installed || !!p.partial || !!p.outdated;
const shown = computed(() => {
  const wanted = filter.value.trim().toLowerCase();
  return all.value
    .filter((p) => show.value === "all" || (show.value === "installed") === here(p))
    .filter((p) => !wanted || [p.id, p.description, ...(p.binaries ?? []), ...(p.packages ?? [])].some((v) => v?.toLowerCase().includes(wanted)));
});

function state(p: Package): { tone: Tone; word: string } {
  if (p.installed) return { tone: "ok", word: "Installed" };
  if (p.outdated) return { tone: "warn", word: "Update available" };
  return p.partial ? { tone: "warn", word: "Part of it is missing" } : { tone: "idle", word: "Not installed" };
}
const verb = (p: Package): string => (p.outdated ? "Update" : p.partial ? "Complete" : "Install");

const install = (p: Package): void =>
  void run(`package/${p.id}`, (api) => api.post(`/packages/${segment(p.id)}`), { label: `${verb(p)} ${p.id}`, done: `${p.id} installed`, refresh: ["packages"] });
const remove = (p: Package): void =>
  void run(`package/${p.id}`, (api) => api.delete(`/packages/${segment(p.id)}`), {
    label: `Remove ${p.id}`,
    confirm: { title: `Remove ${p.id}?`, body: "Apps that use it stop working. What other packages still need stays.", action: `Remove ${p.id}`, icon: Trash2 },
    done: `${p.id} removed`,
    refresh: ["packages"],
  });
</script>

<template>
  <Section title="System packages" description="Tools apps often need, from Ubuntu or pinned by Cipi. The list is closed: nothing else can be installed from here." flush>
    <template #actions>
      <div class="relative w-52">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <Input v-model="filter" class="h-8 pl-8 text-[13px]" placeholder="Find a tool or command" aria-label="Find a package" />
      </div>
    </template>
    <Remote :from="packages" what="System packages" height="320px" bare>
      <div class="border-b px-5 py-3">
        <FilterChips
          v-model="show"
          label="Which packages"
          :chips="[
            { key: 'all', label: 'All', count: all.length },
            { key: 'installed', label: 'Installed', count: all.filter(here).length },
            { key: 'available', label: 'Available', count: all.filter((p) => !here(p)).length },
          ]"
        />
      </div>
      <ul>
        <li v-for="p in shown" :key="p.id" class="flex items-center gap-4 border-b px-5 py-3 text-[13px] last:border-b-0">
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-baseline gap-x-3">
              <span class="font-mono text-[12.5px] font-medium">{{ p.id }}</span>
              <span v-if="p.version" class="font-mono text-xs text-muted-foreground">{{ p.outdated && p.installed_version ? `${p.installed_version}, ${p.version} is out` : p.version }}</span>
            </p>
            <p class="mt-0.5 text-muted-foreground">{{ p.description }}</p>
            <p v-if="p.id === 'browsershot'" class="mt-0.5 text-xs text-muted-foreground">Chrome itself comes with Puppeteer in the app: these are the libraries it needs to start.</p>
            <p v-if="p.partial && p.missing?.length" class="mt-0.5 text-xs text-warning">Missing: <span class="font-mono">{{ p.missing.join(" ") }}</span></p>
            <p v-if="p.binaries?.length" class="mt-0.5 truncate font-mono text-xs text-faint" :title="p.binaries.join(' ')">{{ p.binaries.join(" ") }}</p>
          </div>
          <Status class="w-40 shrink-0" :tone="state(p).tone">{{ state(p).word }}</Status>
          <div class="flex w-28 shrink-0 justify-end">
            <Button v-if="!p.installed" variant="outline" size="sm" :disabled="isBusy(`package/${p.id}`)" @click="install(p)">
              <Spinner v-if="isBusy(`package/${p.id}`)" class="size-3.5" /><component :is="p.outdated ? ArrowUpCircle : Download" v-else /> {{ verb(p) }}
            </Button>
          </div>
          <div class="w-8 shrink-0"><RowMenu v-if="here(p)" :name="p.id" :busy="isBusy(`package/${p.id}`)" :actions="[{ label: 'Remove', icon: Trash2, danger: true, run: () => remove(p) }]" /></div>
        </li>
        <li v-if="!shown.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">No package matches.</li>
      </ul>
    </Remote>
  </Section>
</template>
