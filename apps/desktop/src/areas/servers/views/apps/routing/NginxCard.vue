<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError } from "../../../api";
import { size } from "../../../lib/format";
import { confirm } from "../../../ui/confirm";
import CopyText from "../../../ui/CopyText.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useServerData, type FormErrors } from "../../../useServer";
import { useApp } from "../useApp";

/** The app's own lines in its nginx site. nginx tests them before they count. */
interface Nginx {
  config?: string;
  max_bytes?: number;
  active?: boolean;
  suspended?: boolean;
}
const { name, path, data } = useApp();
const { run, isBusy } = useActions();
const nginx = useServerData<Nginx>(data("nginx"), (api) => api.get(path("nginx")));
const text = ref("");
const reasons = ref<string[]>([]);
const saved = computed(() => nginx.data.value?.config ?? "");
const changed = computed(() => text.value.trimEnd() !== saved.value.trimEnd());
watch(
  saved,
  (now, before) => {
    if (before === undefined || text.value === (before ?? "") || !changed.value) text.value = now;
  },
  { immediate: true },
);
const bytes = computed(() => new Blob([text.value]).size);
const max = computed(() => nginx.data.value?.max_bytes ?? 32_768);
const PLACEHOLDER = 'client_max_body_size 512M;\n\nlocation ^~ /downloads/ {\n    add_header Cache-Control "public, max-age=31536000, immutable";\n}';

/** The server names every line it refuses. */
const errors: FormErrors = {
  message: ref(null),
  fields: ref({}),
  set: (error) => {
    const all = Object.values(error.errors).flat().map(String);
    reasons.value = (all.length ? all : toServerError(error).message.split("\n")).filter(Boolean).slice(0, 25);
  },
  clear: () => (reasons.value = []),
};

async function save(config: string): Promise<void> {
  const empty = config.trim() === "";
  await run("nginx", (api) => (empty ? api.delete(path("nginx"), { timeout: 60 }) : api.put(path("nginx"), { config }, { timeout: 60 })), {
    label: "Save the nginx directives",
    done: empty ? "Directives removed" : "Directives are live",
    form: errors,
    after: (reply) => {
      nginx.mutate((reply.data ?? {}) as Nginx);
      text.value = saved.value;
    },
  });
}
async function remove(): Promise<void> {
  if (await confirm({ title: `Remove the nginx directives of ${name}?`, body: "The site goes back to what Cipi writes for it.", action: "Remove them" })) await save("");
}
</script>

<template>
  <Section title="nginx directives" description="Headers, limits, rewrites and location blocks of this app. nginx tests them first: a mistake changes nothing.">
    <template #actions><Status v-if="saved.trim()" :tone="nginx.data.value?.active ? 'ok' : 'warn'">{{ nginx.data.value?.active ? "Live" : nginx.data.value?.suspended ? "Waiting for the app to resume" : "Saved, not in use" }}</Status></template>
    <Remote :from="nginx" what="nginx directives" height="10rem" bare>
      <form class="space-y-3" @submit.prevent="save(text)">
        <TextArea v-model="text" mono :rows="Math.min(24, Math.max(7, text.split('\n').length + 1))" :placeholder="PLACEHOLDER" aria-label="nginx directives" />
        <InfoBanner v-if="reasons.length" variant="destructive">
          <p class="font-medium">Refused, so nothing changed on the server.</p>
          <p v-for="reason in reasons" :key="reason" class="font-mono">{{ reason }}</p>
        </InfoBanner>
        <div class="flex items-center gap-2">
          <Button type="submit" variant="outline" size="sm" :disabled="!changed || bytes > max || isBusy('nginx')"><Spinner v-if="isBusy('nginx')" class="size-3.5" />Save and reload nginx</Button>
          <Button v-if="changed" variant="ghost" size="sm" @click="text = saved">Discard changes</Button>
          <Button v-if="saved.trim()" variant="ghost" size="sm" :disabled="isBusy('nginx')" @click="remove">Remove</Button>
          <span class="ml-auto text-xs" :class="bytes > max ? 'text-destructive' : 'text-faint'">{{ size(bytes) }} of {{ size(max) }}</span>
        </div>
      </form>
    </Remote>
    <template #note>
      <span class="flex flex-wrap items-center gap-x-1.5">Not from here: include, listen, server_name, log paths, certificates and *_pass. For all of nginx, on the server: <CopyText :value="`sudo cipi nginx edit ${name}`" label="the command" /></span>
    </template>
  </Section>
</template>
