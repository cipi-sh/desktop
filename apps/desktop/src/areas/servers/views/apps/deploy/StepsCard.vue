<script setup lang="ts">
import { computed, reactive, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError } from "../../../api";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import { appType } from "../app";
import { BUILD_PLACEHOLDER } from "../rules";
import { useApp } from "../useApp";
import { formOf, hasBuild, hasTimeouts, hooksOf, payloadOf, stepsProblems, type Hook, type Steps } from "./steps";

/** What a deploy does besides fetching the code. Cipi writes deploy.php from it. */
const { app, path, data } = useApp();
const { run, isBusy } = useActions();
const errors = useFormErrors(["keep_releases", "build_timeout", "step_timeout", "node_build", "extra_artisan"]);
const type = computed(() => appType(app.value));
const steps = useServerData<Steps>(data("deploy-config"), (api) => api.get(path("deploy-config")));
/** Not every type has them on every server. */
const none = computed(() => {
  const error = steps.error.value ? toServerError(steps.error.value) : null;
  return error !== null && (error.unsupported || error.status === 422 || error.status === 503);
});
const form = reactive(formOf({}));
const saved = computed(() => formOf(steps.data.value ?? {}));
const reset = (): void => void Object.assign(form, structuredClone(saved.value));
watch(saved, reset, { immediate: true });
const changed = computed(() => JSON.stringify(form) !== JSON.stringify(saved.value));
const wrong = computed(() => stepsProblems(form, type.value, steps.data.value ?? {}));
const bad = computed(() => Object.values(wrong.value).some(Boolean));
const horizon = computed(() => ("horizon" in app.value ? app.value.horizon === true : null));
const minutes = (value: string): string => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 60 ? `${Math.floor(n / 60)} min${n % 60 ? ` ${n % 60} s` : ""}` : "";
};
const HOOKS = computed<Record<Hook, { label: string; hint: string }>>(() => ({
  predeploy_snapshot: { label: "Dump the database first", hint: "To go back to when a migration goes wrong." },
  migrate: { label: "Run the migrations", hint: type.value === "symfony" ? "doctrine:migrations:migrate" : type.value === "laravel" ? "artisan migrate --force" : "Before the release goes live." },
  optimize: { label: "Cache config, routes and views", hint: "artisan optimize" },
  storage_link: { label: "Link the public storage", hint: "artisan storage:link" },
  queue_restart: { label: "Restart the queue workers", hint: horizon.value ? "artisan queue:restart. This app runs Horizon, so the next one matters." : "artisan queue:restart" },
  horizon_terminate: { label: "Restart Horizon", hint: horizon.value === false ? "artisan horizon:terminate. Skipped, there is no Horizon here." : "artisan horizon:terminate" },
}));

async function save(): Promise<void> {
  if (bad.value) return;
  await run("deploy-config", (api) => api.put(path("deploy-config"), payloadOf(form, type.value, steps.data.value ?? {}) as Record<string, unknown>), {
    label: "Save the steps",
    done: "Saved for the next deploy",
    form: errors,
    after: (reply) => (reply.data ? steps.mutate(reply.data as Steps) : void steps.refresh({ force: true })),
  });
}
</script>

<template>
  <Section v-if="!none" title="What a deploy does" description="Cipi writes deploy.php from this. It counts from the next deploy.">
    <Remote v-slot="{ data: found }" :from="steps" what="The steps" height="14rem" bare>
      <form class="space-y-5" @submit.prevent="save">
        <div class="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Check v-for="hook in hooksOf(type)" :key="hook" v-model="form.on[hook]" :label="HOOKS[hook].label" :hint="HOOKS[hook].hint" />
        </div>
        <Field v-if="hasBuild(type)" v-slot="{ id }" label="Build the assets" :error="wrong.node_build || errors.fields.value.node_build" hint="Leave it empty for no build."><Input :id="id" v-model="form.node" class="font-mono text-[13px]" :placeholder="BUILD_PLACEHOLDER" maxlength="200" spellcheck="false" /></Field>
        <Field v-if="type === 'laravel'" v-slot="{ id }" label="More artisan commands" hint="One per line. They run after the migrations." :error="errors.fields.value.extra_artisan"><TextArea :id="id" v-model="form.artisan" mono :rows="3" placeholder="scout:sync-index-settings" /></Field>
        <div class="grid gap-4 sm:grid-cols-3">
          <Field v-slot="{ id }" label="Releases to keep" :error="wrong.keep_releases || errors.fields.value.keep_releases" hint="To roll back to."><Input :id="id" v-model="form.keep" class="font-mono text-[13px]" inputmode="numeric" maxlength="2" /></Field>
          <template v-if="hasTimeouts(found)">
            <Field v-slot="{ id }" label="Stop a build after (s)" :error="wrong.build_timeout || errors.fields.value.build_timeout" :hint="minutes(form.build)"><Input :id="id" v-model="form.build" class="font-mono text-[13px]" inputmode="numeric" maxlength="4" /></Field>
            <Field v-slot="{ id }" label="Stop any other step after (s)" :error="wrong.step_timeout || errors.fields.value.step_timeout" :hint="minutes(form.step)"><Input :id="id" v-model="form.step" class="font-mono text-[13px]" inputmode="numeric" maxlength="4" /></Field>
          </template>
        </div>
        <InfoBanner v-if="errors.message.value" variant="destructive">{{ errors.message.value }}</InfoBanner>
        <div class="flex gap-2">
          <Button type="submit" variant="outline" size="sm" :disabled="!changed || bad || isBusy('deploy-config')"><Spinner v-if="isBusy('deploy-config')" class="size-3.5" />Save</Button>
          <Button v-if="changed" variant="ghost" size="sm" @click="reset">Discard changes</Button>
        </div>
      </form>
    </Remote>
  </Section>
</template>
