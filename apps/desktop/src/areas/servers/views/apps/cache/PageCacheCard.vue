<script setup lang="ts">
import { computed, reactive, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { size, str } from "../../../lib/format";
import Check from "../../../ui/Check.vue";
import { confirm } from "../../../ui/confirm";
import Field from "../../../ui/Field.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors } from "../../../useServer";
import { useApp } from "../useApp";
import { choices, memoryOf, sizeLabel, SIZES, ttlLabel, TTLS, type PageCache } from "./rules";

/** nginx keeps the pages PHP made. How long, how much, and where. */
const props = defineProps<{ cache: PageCache }>();
const emit = defineEmits<{ change: [PageCache] }>();
const { name, path } = useApp();
const { run, isBusy } = useActions();
const errors = useFormErrors();

const form = reactive({ ttl: "10m", size: "256m", storage: "disk", clear: true });
const was = computed(() => ({ ttl: str(props.cache.ttl) || "10m", size: str(props.cache.size) || "256m", storage: str(props.cache.storage) || "disk", clear: props.cache.clear_on_deploy !== false }));
watch(was, (now) => Object.assign(form, now), { immediate: true });
const changed = computed(() => JSON.stringify(form) !== JSON.stringify(was.value));
const on = computed(() => props.cache.enabled === true);
const live = computed(() => on.value && props.cache.active === true);
const hasStorage = computed(() => "storage" in props.cache);
const memory = computed(() => {
  const { ram_mb: ram = 0, limit_mb: limit = 0, others_mb: others = 0 } = props.cache.memory ?? {};
  const wants = memoryOf(form.size);
  return { ram, limit, others, wants, fits: limit === 0 || wants + others <= limit };
});
const took = (reply: { data?: unknown }): void => emit("change", (reply.data ?? {}) as PageCache);

async function save(): Promise<void> {
  const body: Record<string, unknown> = { enabled: true, ttl: form.ttl, size: form.size, clear_on_deploy: form.clear };
  if (hasStorage.value) body.storage = form.storage;
  await run("cache", (api) => api.put(path("cache"), body, { timeout: 60 }), { label: "Save the page cache", done: on.value ? "Page cache saved" : "Page cache is on", form: errors, after: took });
}
async function off(): Promise<void> {
  if (await confirm({ title: `Turn the page cache of ${name} off?`, body: "Its pages are deleted, and every request runs PHP again.", action: "Turn off" }))
    await run("cache", (api) => api.put(path("cache"), { enabled: false }), { label: "Turn the page cache off", done: "Page cache is off", after: took });
}
const clear = (): Promise<boolean> => run("cache/clear", (api) => api.post(path("cache", "clear")), { label: "Empty the cache", done: "Cache emptied", after: took });
</script>

<template>
  <Section title="Page cache" description="nginx answers with the page PHP made last time. For sites that look the same to everyone who is not signed in.">
    <template #actions>
      <Status class="mr-2" :tone="live ? 'ok' : on ? 'warn' : 'idle'">{{ live ? "On" : on ? "On, waiting for the app to resume" : "Off" }}</Status>
      <Button v-if="on" variant="outline" size="sm" :disabled="isBusy('cache/clear')" @click="clear"><Spinner v-if="isBusy('cache/clear')" class="size-3.5" />Empty it now</Button>
    </template>
    <dl v-if="on" class="mb-5 grid grid-cols-3 border bg-background">
      <div class="px-4 py-3"><dt class="text-xs text-muted-foreground">Pages kept</dt><dd class="mt-0.5 font-display text-lg font-semibold tabular-nums">{{ (cache.files ?? 0).toLocaleString("en") }}</dd></div>
      <div class="border-l px-4 py-3"><dt class="text-xs text-muted-foreground">{{ cache.in_memory ? "In memory" : "On disk" }}</dt><dd class="mt-0.5 font-display text-lg font-semibold tabular-nums">{{ size(cache.bytes ?? 0) }} <span class="font-sans text-xs font-normal text-muted-foreground">of {{ sizeLabel(cache.size ?? "") }}</span></dd></div>
      <div class="border-l px-4 py-3"><dt class="text-xs text-muted-foreground">Each for</dt><dd class="mt-0.5 font-display text-lg font-semibold">{{ ttlLabel(cache.ttl ?? "") }}</dd></div>
    </dl>
    <InfoBanner v-if="on && cache.storage === 'memory' && cache.in_memory === false" variant="warning" class="mb-4">The memory could not be set aside, so the pages are on disk for now.</InfoBanner>
    <form class="space-y-4" @submit.prevent="save">
      <div class="grid gap-4 sm:grid-cols-3">
        <Field v-slot="{ id }" label="Keep a page for" hint="Unless the app says otherwise in Cache-Control."><Select :id="id" v-model="form.ttl" class="h-9 w-full" :options="choices(TTLS, was.ttl, ttlLabel)" /></Field>
        <Field v-slot="{ id }" label="Use at most" hint="Beyond it, the least visited pages go."><Select :id="id" v-model="form.size" class="h-9 w-full" :options="choices(SIZES, was.size, sizeLabel)" /></Field>
        <Field v-if="hasStorage" v-slot="{ id }" label="Keep them" :hint="form.storage === 'disk' ? 'Linux keeps the pages read most in memory anyway.' : `Takes ${memory.wants} MB${memory.ram ? ` of the server's ${memory.ram}` : ''}. Empty after a reboot.`" :error="form.storage === 'memory' && !memory.fits ? `This server gives such caches ${memory.limit} MB, and others take ${memory.others}.` : null">
          <Select :id="id" v-model="form.storage" class="h-9 w-full" :options="[{ value: 'disk', label: 'On disk' }, { value: 'memory', label: 'In memory' }]" />
        </Field>
      </div>
      <Check v-model="form.clear" label="Empty it after every deploy" hint="So that visitors never see pages of the old release." />
      <InfoBanner v-if="errors.message.value" variant="destructive">{{ errors.message.value }}</InfoBanner>
      <div class="flex gap-2">
        <Button type="submit" variant="outline" size="sm" :disabled="isBusy('cache') || (on && !changed) || (form.storage === 'memory' && !memory.fits)"><Spinner v-if="isBusy('cache')" class="size-3.5" />{{ on ? "Save" : "Turn the page cache on" }}</Button>
        <Button v-if="on" variant="ghost" size="sm" :disabled="isBusy('cache')" @click="off">Turn off</Button>
      </div>
    </form>
  </Section>
</template>
