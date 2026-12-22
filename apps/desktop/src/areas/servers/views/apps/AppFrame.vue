<script setup lang="ts">
import { ArrowUpRight, ChevronDown, Copy, Pause, Play, Rocket, RotateCw, Settings2, Trash2, Wrench } from "lucide-vue-next";
import { computed, defineAsyncComponent, ref, watch } from "vue";
import { RouterLink, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { segment } from "../../api";
import CopyText from "../../ui/CopyText.vue";
import Remote from "../../ui/Remote.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useServer, useServerData } from "../../useServer";
import { canClone, canDeploy, envOf, hasOwnServer, isOctane, kindLabel, previewOf, runtimeLabel, siteUrl, type App } from "./app";
import AppSection from "./AppSection.vue";
import AppStatus from "./AppStatus.vue";
import DeployBanner from "./deploy/DeployBanner.vue";
import { followDeploys, useDeploy } from "./deploy/data";
import { provideDialogs } from "./dialogs";
import CloneAppDialog from "./edit/CloneAppDialog.vue";
import EditAppDialog from "./edit/EditAppDialog.vue";
import EnvTag from "./EnvTag.vue";
import { APP_SECTIONS, sectionsOf } from "./sections";
import { useAppActions } from "./useAppActions";

/**
 * An app's page: its name and what can be done to all of it above, its
 * sections beside, the open one in the middle.
 */
const props = defineProps<{ name: string; section: string }>();
const { id, server } = useServer();
const router = useRouter();
const actions = useAppActions();
const key = `apps/${props.name}`;
const app = useServerData<App>(key, (api) => api.get(`/apps/${segment(props.name)}`));
followDeploys(props.name);
const { active } = useDeploy(props.name);
const { editing, cloning } = provideDialogs();
const section = ref<InstanceType<typeof AppSection> | null>(null);
const reading = ref(false);

async function refresh(): Promise<void> {
  reading.value = true;
  await Promise.all([app.refresh(), section.value?.refresh()]);
  reading.value = false;
}

const groups = computed(() => (app.data.value ? sectionsOf(app.data.value) : []));
const options = computed(() => groups.value.flatMap((group) => group.sections.map((section) => ({ value: section.name, label: section.label }))));
const views = Object.fromEntries(APP_SECTIONS.map((section) => [section.name, defineAsyncComponent(section.view as never)]));
/** A section this app does not have, from an old link, is the first one. */
const shown = computed(() => (options.value.some((option) => option.value === props.section) ? props.section : "overview"));
const menu = ref<HTMLElement | null>(null);
watch([menu, shown], () => menu.value?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }), { flush: "post" });
const at = (section: string): string => `/servers/${id}/apps/${segment(props.name)}${section === "overview" ? "" : `/${section}`}`;
const deploying = computed(() => active.value || actions.isBusy(`deploy/${props.name}`));
const working = computed(() => (active.value ? "Deploying" : actions.working(props.name)));
const what = (data: App): string => [kindLabel(data), runtimeLabel(data), isOctane(data) ? "Octane" : ""].filter((word, i, all) => word && !(all[i - 1] ?? "").endsWith(` ${word}`)).join(", ");
const open = (data: App): Promise<boolean> => toastOnError("Could not open the browser", () => openInBrowser(siteUrl(data)));
</script>

<template>
  <ServerPage :title="name" fill :refreshing="reading || app.refreshing.value" @refresh="refresh">
    <template v-if="app.data.value" #actions>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button variant="outline">Actions <ChevronDown /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="min-w-[210px]">
          <DropdownMenuItem @select="editing = true"><Settings2 class="size-4" /> Change settings</DropdownMenuItem>
          <DropdownMenuItem v-if="canClone(app.data.value)" @select="cloning = true"><Copy class="size-4" /> Make a copy</DropdownMenuItem>
          <DropdownMenuItem v-if="hasOwnServer(app.data.value)" :disabled="actions.isBusy(`restart/${name}`)" @select="actions.restart(app.data.value)"><RotateCw class="size-4" /> Restart its process</DropdownMenuItem>
          <DropdownMenuItem :disabled="actions.isBusy(`permissions/${name}`)" @select="actions.fixPermissions(app.data.value)"><Wrench class="size-4" /> Fix permissions</DropdownMenuItem>
          <DropdownMenuItem v-if="app.data.value.suspended" @select="actions.resume(app.data.value)"><Play class="size-4" /> Resume</DropdownMenuItem>
          <DropdownMenuItem v-else @select="actions.suspend(app.data.value)"><Pause class="size-4" /> Suspend</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="text-destructive focus:text-destructive" @select="actions.remove(app.data.value)"><Trash2 class="size-4" /> Delete app</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button v-if="canDeploy(app.data.value)" :disabled="deploying" @click="actions.deploy(name)"><Spinner v-if="deploying" class="size-4 text-current" /><Rocket v-else /> Deploy</Button>
    </template>

    <Remote v-slot="{ data }" :from="app" what="This app">
      <div class="flex h-full flex-col">
        <div class="flex h-11 shrink-0 items-center gap-4 overflow-hidden border-b bg-card px-6 text-[13px]">
          <AppStatus class="shrink-0" :app="data" :working="working" />
          <EnvTag :env="envOf(data)" />
          <button type="button" class="inline-flex min-w-0 items-center gap-1 font-mono text-[12.5px] hover:text-brand focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" :title="`Open ${siteUrl(data)} in the browser`" @click="open(data)">
            <span class="truncate">{{ data.domain }}</span><ArrowUpRight class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
          </button>
          <RouterLink v-if="previewOf(data)" :to="`/servers/${id}/apps/${segment(previewOf(data) ?? '')}`" class="shrink-0 text-muted-foreground underline-offset-2 hover:underline">Preview of {{ previewOf(data) }}</RouterLink>
          <span class="ml-auto shrink-0 text-muted-foreground">{{ what(data) }}</span>
          <CopyText v-if="server?.ip" class="hidden shrink-0 text-muted-foreground lg:inline-flex" :value="server.ip" label="the server's address" />
        </div>
        <DeployBanner :app="data" />

        <div class="flex min-h-0 flex-1 flex-col min-[1240px]:flex-row">
          <nav ref="menu" class="scrollbar-slim hidden w-48 shrink-0 overflow-y-auto border-r py-3 min-[1240px]:block" aria-label="Sections of the app">
            <div v-for="{ group, sections } in groups" :key="group" class="mb-3">
              <p v-if="group" class="eyebrow px-4 pb-1 pt-2">{{ group }}</p>
              <RouterLink
                v-for="item in sections"
                :key="item.name"
                :to="at(item.name)"
                replace
                class="flex h-8 items-center gap-2.5 border-l-2 px-3.5 text-[13px]"
                :class="item.name === shown ? 'border-live bg-selected font-medium' : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground'"
                :aria-current="item.name === shown ? 'page' : undefined"
              >
                <component :is="item.icon" class="size-4 shrink-0" aria-hidden="true" />{{ item.label }}
              </RouterLink>
            </div>
          </nav>
          <div class="border-b px-6 py-3 min-[1240px]:hidden">
            <Select class="w-full" :model-value="shown" :options="options" aria-label="Section" @update:model-value="(to) => router.replace(at(String(to)))" />
          </div>
          <div class="scrollbar-slim min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div class="mx-auto w-full max-w-[1040px] space-y-8 px-6 pb-16 pt-6">
              <AppSection ref="section" :key="shown" :app="data" :name="name" :data-key="key"><component :is="views[shown]" /></AppSection>
            </div>
          </div>
        </div>
      </div>
      <EditAppDialog v-model:open="editing" :app="data" />
      <CloneAppDialog v-if="canClone(data)" v-model:open="cloning" :app="data" />
    </Remote>
  </ServerPage>
</template>
