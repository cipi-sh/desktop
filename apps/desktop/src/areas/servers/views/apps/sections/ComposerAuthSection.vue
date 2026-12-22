<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { toServerError } from "../../../api";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import { useApp } from "../useApp";

/** The keys of private Composer repositories. Shown covered: whoever opens
 *  the page may not be alone. */
const TEMPLATE = JSON.stringify({ "http-basic": { "repo.example.com": { username: "token", password: "" } } }, null, 4);
const { name, path, data } = useApp();
const { run, isBusy } = useActions();
const errors = useFormErrors();
const auth = useServerData<{ content: Record<string, unknown> | null }>(data("auth"), async (api) => {
  try {
    return { content: (await api.get<{ content?: Record<string, unknown> }>(path("auth"))).content ?? {} };
  } catch (e) {
    // "No file yet" is an error of the API, in one of several words.
    const error = toServerError(e);
    if (error.code !== "needs_newer_cipi" && !/\broute\b/i.test(error.message) && (error.status === 404 || /not found|does not exist|no such file/i.test(error.message))) return { content: null };
    throw e;
  }
});
const content = computed(() => auth.data.value?.content ?? null);
const saved = computed(() => (content.value ? JSON.stringify(content.value, null, 4) : ""));
const open = ref(false);
const text = ref("");
watch(saved, (now) => (text.value = now), { immediate: true });
const hosts = computed(() => Object.entries(content.value ?? {}).flatMap(([kind, list]) => (list && typeof list === "object" ? Object.keys(list).map((host) => ({ kind, host })) : [])));
const parsed = computed<{ value: Record<string, unknown> | null; problem: string | null }>(() => {
  try {
    const value: unknown = JSON.parse(text.value);
    return value && typeof value === "object" && !Array.isArray(value) ? { value: value as Record<string, unknown>, problem: null } : { value: null, problem: "The file is one object, between { and }." };
  } catch (e) {
    return { value: null, problem: `This is not valid JSON: ${(e as Error).message.replace(/^JSON\.parse:\s*/, "")}` };
  }
});
const changed = computed(() => text.value.trim() !== saved.value.trim());

function edit(): void {
  if (content.value === null) text.value = TEMPLATE;
  open.value = true;
}
function close(): void {
  text.value = saved.value;
  errors.clear();
  open.value = false;
}
async function save(): Promise<void> {
  const value = parsed.value.value;
  if (!value) return;
  await run(
    "auth",
    async (api) => {
      if (content.value === null) await api.post(path("auth"));
      return api.put(path("auth"), value);
    },
    {
      label: "Save auth.json",
      done: "auth.json is saved",
      form: errors,
      after: () => {
        auth.mutate({ content: value });
        open.value = false;
      },
    },
  );
}
const remove = (): Promise<boolean> =>
  run("auth", (api) => api.delete(path("auth")), {
    label: "Delete auth.json",
    confirm: { title: `Delete the auth.json of ${name}?`, body: "The next deploy cannot fetch packages from private repositories.", action: "Delete file" },
    done: "auth.json is gone",
    after: () => {
      auth.mutate({ content: null });
      open.value = false;
    },
  });
</script>

<template>
  <Section title="Composer auth.json" description="Keys for private Composer repositories such as Nova or Satis. Every release uses it. The password of the site itself is under Access.">
    <template #actions><Status v-if="auth.data.value" :tone="content ? 'ok' : 'idle'">{{ content ? "In use" : "No file" }}</Status></template>
    <Remote :from="auth" what="auth.json" height="8rem" bare>
      <form v-if="open" class="space-y-3" @submit.prevent="save">
        <TextArea v-model="text" mono :rows="Math.min(26, Math.max(9, text.split('\n').length + 1))" aria-label="auth.json" />
        <p v-if="parsed.problem" class="text-xs text-destructive" role="alert">{{ parsed.problem }}</p>
        <InfoBanner v-if="errors.message.value" variant="destructive">{{ errors.message.value }}</InfoBanner>
        <div class="flex items-center gap-2">
          <Button type="submit" variant="outline" size="sm" :disabled="!!parsed.problem || !changed || isBusy('auth')"><Spinner v-if="isBusy('auth')" class="size-3.5" />{{ content ? "Save" : "Create the file" }}</Button>
          <Button variant="ghost" size="sm" @click="close">Cancel</Button>
          <span class="ml-auto text-xs text-muted-foreground">Saving replaces the whole file</span>
        </div>
      </form>
      <div v-else class="flex items-center gap-4">
        <ul v-if="hosts.length" class="min-w-0 flex-1 space-y-1">
          <li v-for="{ kind, host } in hosts" :key="`${kind}/${host}`" class="flex items-baseline gap-3 text-[13px]"><span class="truncate font-mono text-[12.5px]">{{ host }}</span><span class="text-xs text-muted-foreground">{{ kind }}</span></li>
        </ul>
        <p v-else class="min-w-0 flex-1 text-[13px] text-muted-foreground">{{ content ? "The file is there, without a repository in it." : "The app has no auth.json. It needs one when composer.json names a private repository." }}</p>
        <Button variant="outline" size="sm" @click="edit">{{ content ? "Show and edit" : "Create the file" }}</Button>
        <Button v-if="content" variant="ghost" size="sm" :disabled="isBusy('auth')" @click="remove">Delete</Button>
      </div>
    </Remote>
  </Section>
</template>
