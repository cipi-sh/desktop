<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import { toServerError } from "../../../api";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import { useServer, useServerData } from "../../../useServer";
import { appType } from "../app";
import CommandRunner from "../tools/CommandRunner.vue";
import { useApp } from "../useApp";

/** Programs the server lets run in the app's folder, without a shell. */
interface Allowed {
  commands?: string[];
  notes?: string[];
}
const { id } = useServer();
const { app, name, path, data } = useApp();
const type = computed(() => appType(app.value));
const allowed = useServerData<Allowed>(data("run-commands"), async (api) => {
  try {
    return await api.get<Allowed>(path("run-commands"));
  } catch (e) {
    if (!toServerError(e).unsupported) throw e;
    return api.get<Allowed>("/run-commands");
  }
});
const folder = computed(() => (type.value === "custom" ? `/home/${name}/htdocs` : `/home/${name}/current`));
</script>

<template>
  <Section title="Commands">
    <template #description>Runs one program in <code class="font-mono text-[12.5px]">{{ folder }}</code> as the user of the app. For a shell, connect over SSH.</template>
    <Remote v-slot="{ data: found }" :from="allowed" what="Commands" height="12rem" bare>
      <CommandRunner :kind="type" prefix="$" :allowed="found.commands ?? []" />
      <details v-if="found.commands?.length" class="mt-5 border-t pt-4 text-[13px]">
        <summary class="cursor-pointer text-muted-foreground hover:text-foreground">The {{ found.commands.length }} programs the server runs from here</summary>
        <p class="selectable mt-2 font-mono text-[12.5px] leading-relaxed">{{ found.commands.join("  ") }}</p>
        <p v-for="note in found.notes" :key="note" class="mt-1.5 text-xs text-muted-foreground">{{ note }}</p>
      </details>
    </Remote>
    <template v-if="type === 'wordpress'" #note>wp is WP-CLI. If the server does not have it yet, install it from its <RouterLink :to="`/servers/${id}/services`" class="underline underline-offset-2 hover:text-foreground">services</RouterLink>.</template>
  </Section>
</template>
