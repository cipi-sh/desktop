<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import Check from "../../../../ui/Check.vue";
import DetailRow from "../../../../ui/DetailRow.vue";
import Details from "../../../../ui/Details.vue";
import Field from "../../../../ui/Field.vue";
import Kept from "./Kept.vue";
import { cacheBody, cacheForm, engineLabel, nodeProblem, type AppAws } from "./read";
import { useAws } from "./useAws";

const props = defineProps<{ aws: AppAws }>();
const { name, busy, set, unset } = useAws();
const cache = computed(() => props.aws.cache ?? null);
const laravel = computed(() => props.aws.target === "laravel");

const form = ref(cacheForm(null));
const tried = ref(false);
watch(cache, (now) => (form.value = cacheForm(now)), { immediate: true });
const problem = computed(() => (cache.value ? null : nodeProblem(form.value.class)));
const changed = computed(() => form.value.sessions !== !!cache.value?.sessions);
async function save(): Promise<void> {
  tried.value = true;
  if (problem.value) return;
  const made = !cache.value;
  await set(
    "cache",
    cacheBody(form.value, !made, props.aws.target),
    `Keep the cache of ${name} on ElastiCache`,
    "Its cache is on ElastiCache",
    made
      ? {
          title: `Keep the cache of ${name} on ElastiCache?`,
          body: "An instance may be made first. That takes 5 to 15 minutes, and AWS bills it by the hour for as long as it exists. What the cache holds now is not copied.",
          action: "Use ElastiCache",
          calm: true,
        }
      : undefined,
  );
}
const turnOff = (): Promise<boolean> =>
  unset("cache", `Put the cache of ${name} back on the server`, "Its cache is on the server again", {
    title: `Put the cache of ${name} back on the server?`,
    body: `The cache on ElastiCache stays.${cache.value?.sessions ? " Everyone who is signed in has to sign in again." : ""}`,
    action: "Turn it off",
    calm: true,
  });
</script>

<template>
  <InfoBanner v-if="cache?.pending && !cache.attached" variant="warning">The instance was still being made when the job ended. Turn it on again once it is ready.</InfoBanner>
  <Details v-if="cache" class="max-w-[720px]">
    <DetailRow label="Instance"><span class="font-mono text-[12.5px]">{{ cache.instance }}</span> <span class="text-muted-foreground">{{ cache.shared === false ? "the app's own" : "shared by the server's apps" }}</span></DetailRow>
    <DetailRow label="Runs" :value="[engineLabel(cache.engine ?? 'valkey', cache.version), cache.class, cache.status].filter(Boolean).join(', ')" />
    <DetailRow label="User and keys"><span class="font-mono text-[12.5px]">{{ cache.user }}</span>, keys that start with <span class="font-mono text-[12.5px]">{{ cache.prefix }}</span></DetailRow>
  </Details>
  <p v-else class="max-w-[640px] text-[13px] leading-relaxed text-muted-foreground">Valkey on ElastiCache, over TLS. On the instance the server's apps share, the app reaches only its own keys.</p>
  <form class="max-w-[560px] space-y-4" @submit.prevent="save">
    <template v-if="!cache">
      <Check v-model="form.dedicated" label="An instance of its own" hint="Otherwise it uses the one the server's apps share, which is made if it is not there." />
      <Field v-slot="{ id, invalid }" class="md:w-64" label="Node type" hint="For an instance made now." :error="tried ? problem : null"><Input :id="id" v-model="form.class" class="font-mono" spellcheck="false" :aria-invalid="invalid" /></Field>
    </template>
    <Check v-if="laravel" v-model="form.sessions" label="Keep sessions there too" hint="Everyone who is signed in has to sign in again, once." />
    <p v-if="cache?.attached && cache.shared !== false && laravel" class="text-xs leading-relaxed text-muted-foreground">On a shared instance <span class="font-mono">php artisan cache:clear</span> is refused, as it would empty the cache of the other apps.</p>
    <div class="flex flex-wrap gap-2">
      <Button v-if="!cache?.attached || changed" type="submit" variant="outline" size="sm" :disabled="busy()">{{ cache?.attached ? "Save" : cache ? "Turn it on again" : "Use ElastiCache" }}</Button>
      <Button v-if="cache?.attached" type="button" variant="outline" size="sm" :disabled="busy()" @click="turnOff">Turn it off</Button>
    </div>
  </form>
  <Kept v-if="cache && !cache.attached" service="cache">The cache on ElastiCache is still there.</Kept>
</template>
