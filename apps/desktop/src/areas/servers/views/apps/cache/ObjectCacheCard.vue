<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { str } from "../../../lib/format";
import { confirm } from "../../../ui/confirm";
import CopyText from "../../../ui/CopyText.vue";
import Field from "../../../ui/Field.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status, { type Tone } from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import { useApp } from "../useApp";
import { choices, MEMORIES, objectState, sizeLabel, type ObjectCache, type ObjectState } from "./rules";

/** WordPress's object cache: a Valkey of its own for what it asks the database
 *  over and over. For signed-in visitors, whom the page cache never answers. */
const { name, path, data } = useApp();
const { run, isBusy } = useActions();
const errors = useFormErrors();
const cache = useServerData<ObjectCache>(data("cache/object"), (api) => api.get(path("cache", "object")));
const state = computed(() => objectState(cache.data.value));
const on = computed(() => cache.data.value?.enabled === true);
const memory = ref("64mb");
watch(() => str(cache.data.value?.memory), (now) => (memory.value = now || "64mb"), { immediate: true });
const SAID: Record<ObjectState, { tone: Tone; word: string }> = {
  ready: { tone: "ok", word: "On, WordPress uses it" },
  plugin: { tone: "warn", word: "On, one step left in WordPress" },
  "other-dropin": { tone: "warn", word: "On, but another plugin is in the way" },
  config: { tone: "bad", word: "wp-config.php was changed" },
  stopped: { tone: "bad", word: "Its Valkey is stopped" },
  disabled: { tone: "idle", word: "Off" },
  off: { tone: "idle", word: "Off" },
  "not-wordpress": { tone: "idle", word: "No WordPress here" },
  unsupported: { tone: "idle", word: "Not for this app" },
};
const took = (reply: { data?: unknown }): void => cache.mutate((reply.data ?? {}) as ObjectCache);
const save = (): Promise<boolean> =>
  run("cache/object", (api) => api.put(path("cache", "object"), { enabled: true, memory: memory.value }, { timeout: 120 }), { label: "Save the object cache", done: on.value ? "Object cache saved" : "Object cache is on", form: errors, after: took });
async function off(): Promise<void> {
  if (on.value && !(await confirm({ title: `Turn the object cache of ${name} off?`, body: "Its Valkey goes with all it holds, and Cipi's lines leave wp-config.php.", action: "Turn off" }))) return;
  await run("cache/object", (api) => api.put(path("cache", "object"), { enabled: false }, { timeout: 120 }), { label: "Turn the object cache off", done: "Object cache is off", form: errors, after: took });
}
const flush = (): Promise<boolean> => run("cache/object/flush", (api) => api.post(path("cache", "object", "flush")), { label: "Empty the object cache", done: "Object cache emptied", after: took });
const plugin = (): Promise<boolean> => toastOnError("Could not open the browser", () => openInBrowser("https://wordpress.org/plugins/redis-cache/"));
</script>

<template>
  <Section v-if="state !== 'not-wordpress' && state !== 'unsupported' || !cache.data.value" title="Object cache" description="For the pages the page cache never answers: wp-admin, carts, signed-in visitors. WordPress asks its database less.">
    <template #actions>
      <Status v-if="cache.data.value" class="mr-2" :tone="SAID[state].tone">{{ SAID[state].word }}</Status>
      <Button v-if="on" variant="outline" size="sm" :disabled="isBusy('cache/object/flush')" @click="flush">Empty it now</Button>
    </template>
    <Remote v-slot="{ data: found }" :from="cache" what="The object cache" height="7rem" bare>
      <dl v-if="on" class="mb-5 grid grid-cols-3 border bg-background">
        <div class="px-4 py-3"><dt class="text-xs text-muted-foreground">Keys</dt><dd class="mt-0.5 font-display text-lg font-semibold tabular-nums">{{ (found.keys ?? 0).toLocaleString("en") }}</dd></div>
        <div class="border-l px-4 py-3"><dt class="text-xs text-muted-foreground">Memory</dt><dd class="mt-0.5 font-display text-lg font-semibold tabular-nums">{{ found.used_memory ?? "0" }} <span class="font-sans text-xs font-normal text-muted-foreground">of {{ sizeLabel(found.memory ?? "") }}</span></dd></div>
        <div class="border-l px-4 py-3"><dt class="text-xs text-muted-foreground">Found there</dt><dd class="mt-0.5 font-display text-lg font-semibold tabular-nums">{{ typeof found.hit_ratio === "number" ? `${Math.round(found.hit_ratio * 10) / 10}%` : "No reads yet" }}</dd></div>
      </dl>
      <InfoBanner v-if="state === 'plugin'" class="mb-4">In WordPress, install and activate the <button type="button" class="font-medium text-foreground underline underline-offset-2" @click="plugin">Redis Object Cache</button> plugin, then press Enable Object Cache under Settings, Redis. There is nothing to fill in.</InfoBanner>
      <InfoBanner v-else-if="state === 'other-dropin'" variant="warning" class="mb-4">Another plugin has its object cache in wp-content/object-cache.php. Turn that one off in WordPress, then enable Redis Object Cache.</InfoBanner>
      <InfoBanner v-else-if="state === 'config'" variant="destructive" class="mb-4">Cipi's lines are gone from wp-config.php, so WordPress does not find its Valkey. Save to write them again.</InfoBanner>
      <InfoBanner v-else-if="state === 'stopped'" variant="destructive" class="mb-4"><span class="flex flex-wrap items-center gap-x-1.5">Start it on the server: <CopyText :value="`sudo cipi valkey restart ${name}`" label="the command" /></span></InfoBanner>
      <InfoBanner v-else-if="state === 'disabled'" class="mb-4">The plugin's file is still in wp-content. In WordPress, under Settings, Redis, press Disable Object Cache. Then remove the last line of Cipi here.</InfoBanner>
      <InfoBanner v-if="found.config?.conflict" variant="warning" class="mb-4">wp-config.php sets {{ found.config.conflict }} itself, which would win over Cipi. Remove the WP_REDIS lines of your own first.</InfoBanner>
      <form class="space-y-4" @submit.prevent="save">
        <Field v-slot="{ id }" class="max-w-xs" label="Memory" hint="When it is full, what was used least recently goes."><Select :id="id" v-model="memory" class="h-9 w-full" :options="choices(MEMORIES, str(found.memory), sizeLabel)" /></Field>
        <InfoBanner v-if="errors.message.value" variant="destructive">{{ errors.message.value }}</InfoBanner>
        <div class="flex gap-2">
          <Button type="submit" variant="outline" size="sm" :disabled="isBusy('cache/object') || (state === 'ready' && memory === found.memory)"><Spinner v-if="isBusy('cache/object')" class="size-3.5" />{{ on ? "Save" : "Turn the object cache on" }}</Button>
          <Button v-if="on || state === 'disabled'" variant="ghost" size="sm" :disabled="isBusy('cache/object')" @click="off">{{ on ? "Turn off" : "Remove Cipi's line" }}</Button>
        </div>
      </form>
    </Remote>
  </Section>
</template>
