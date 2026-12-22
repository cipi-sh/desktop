<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import { RouterLink, useRouter } from "vue-router";

import Select from "@/components/ui/Select.vue";

import { segment } from "../../api";
import Remote from "../../ui/Remote.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useServer, useServerData } from "../../useServer";
import type { App } from "./app";
import AppSection from "./AppSection.vue";
import { APP_SECTIONS, sectionsOf } from "./sections";

/**
 * An app's page: its name and what can be done to all of it above, its
 * sections beside, the open one in the middle.
 */
const props = defineProps<{ name: string; section: string }>();
const { id } = useServer();
const router = useRouter();
const key = `apps/${props.name}`;
const app = useServerData<App>(key, (api) => api.get(`/apps/${segment(props.name)}`));

const groups = computed(() => (app.data.value ? sectionsOf(app.data.value) : []));
const options = computed(() => groups.value.flatMap((group) => group.sections.map((section) => ({ value: section.name, label: section.label }))));
const views = Object.fromEntries(APP_SECTIONS.map((section) => [section.name, defineAsyncComponent(section.view as never)]));
const at = (section: string): string => `/servers/${id}/apps/${segment(props.name)}${section === "overview" ? "" : `/${section}`}`;
</script>

<template>
  <ServerPage :title="name" fill :refreshing="app.refreshing.value" @refresh="app.refresh()">
    <Remote v-slot="{ data }" :from="app" what="This app">
      <div class="flex h-full flex-col min-[1240px]:flex-row">
        <nav class="scrollbar-slim hidden w-48 shrink-0 overflow-y-auto border-r py-3 min-[1240px]:block" aria-label="Sections of the app">
          <div v-for="{ group, sections } in groups" :key="group" class="mb-3">
            <p v-if="group" class="eyebrow px-4 pb-1 pt-2">{{ group }}</p>
            <RouterLink
              v-for="item in sections"
              :key="item.name"
              :to="at(item.name)"
              replace
              class="flex h-8 items-center gap-2.5 border-l-2 px-3.5 text-[13px]"
              :class="item.name === section ? 'border-live bg-selected font-medium' : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground'"
              :aria-current="item.name === section ? 'page' : undefined"
            >
              <component :is="item.icon" class="size-4 shrink-0" aria-hidden="true" />{{ item.label }}
            </RouterLink>
          </div>
        </nav>
        <div class="border-b px-6 py-3 min-[1240px]:hidden">
          <Select class="w-full" :model-value="section" :options="options" aria-label="Section" @update:model-value="(to) => router.replace(at(String(to)))" />
        </div>
        <div class="scrollbar-slim min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div class="mx-auto w-full max-w-[1040px] space-y-8 px-6 pb-16 pt-6">
            <AppSection :app="data" :name="name" :data-key="key"><component :is="views[section] ?? views.overview" :key="section" /></AppSection>
          </div>
        </div>
      </div>
    </Remote>
  </ServerPage>
</template>
