<script setup lang="ts">
import { Folder, FolderPlus } from "lucide-vue-next";
import { onMounted, ref } from "vue";

import PreviousSites from "@/components/onboarding/PreviousSites.vue";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useDaemon } from "@/composables/useDaemon";
import { useTld } from "@/composables/useTld";
import { park, pickDirectory, sitesAndParked, type IpcError } from "@/ipc/client";

/**
 * The folder the user keeps projects in. Shows the sites it gave at once, which
 * explains parking better than any text about it.
 */
const emit = defineEmits<{ parked: [] }>();
const { refresh } = useDaemon();
const tld = useTld();

const SHOWN = 8;
const folders = ref<string[]>([]);
const sites = ref<string[]>([]);
const busy = ref(false);
const error = ref("");

async function load(): Promise<void> {
  const found = await sitesAndParked();
  folders.value = found.parked;
  sites.value = found.sites.map((site) => site.name).sort();
  if (folders.value.length) emit("parked");
}

async function reload(): Promise<void> {
  await Promise.all([load(), refresh()]).catch(() => {});
}

async function choose(): Promise<void> {
  const folder = await pickDirectory();
  if (!folder) return;
  busy.value = true;
  error.value = "";
  try {
    await park(folder);
    await Promise.all([load(), refresh()]);
  } catch (e) {
    error.value = (e as IpcError).message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => load().catch(() => {}));
</script>

<template>
  <section>
    <h2 class="font-display text-[26px] font-bold leading-tight tracking-tight">Where are your projects?</h2>
    <p class="mt-2 text-sm text-muted-foreground">
      Choose the folder you keep them in. Every project inside opens at its own address, such as
      <span class="font-mono text-foreground">shop.{{ tld }}</span
      >. Nothing is moved or changed.
    </p>

    <PreviousSites class="mt-6" @brought="reload" />

    <div v-if="folders.length" class="mt-6 border bg-card" data-testid="setup-sites">
      <p v-for="folder in folders" :key="folder" class="flex items-center gap-2.5 border-b px-4 py-3 font-mono text-[13px]">
        <Folder class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="truncate">{{ folder }}</span>
      </p>
      <div class="px-4 py-3.5">
        <p class="text-[13px] font-semibold">
          {{ sites.length === 0 ? "No projects in here yet" : sites.length === 1 ? "1 site is ready" : `${sites.length} sites are ready` }}
        </p>
        <p v-if="sites.length === 0" class="mt-1 text-[13px] text-muted-foreground">
          Whatever you put in this folder from now on becomes a site.
        </p>
        <ul v-else class="mt-2 flex flex-wrap gap-1.5">
          <li v-for="site in sites.slice(0, SHOWN)" :key="site" class="border bg-background px-2 py-0.5 font-mono text-xs">
            {{ site }}.{{ tld }}
          </li>
          <li v-if="sites.length > SHOWN" class="px-1 py-0.5 text-xs text-muted-foreground">
            and {{ sites.length - SHOWN }} more
          </li>
        </ul>
      </div>
    </div>

    <p v-if="error" role="alert" class="mt-4 text-[13px] text-destructive">{{ error }}</p>
    <Button class="mt-6" :variant="folders.length ? 'outline' : 'default'" :disabled="busy" @click="choose">
      <Spinner v-if="busy" class="!size-4" /><FolderPlus v-else />
      {{ folders.length ? "Add another folder" : "Choose a folder" }}
    </Button>
  </section>
</template>
