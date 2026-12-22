<script setup lang="ts">
import { Ban, FolderTree, Lock, LockOpen, SquareTerminal } from "lucide-vue-next";
import { computed, reactive, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import Switch from "@/components/ui/Switch.vue";

import { openSshOf } from "../../../keep";
import { count, str } from "../../../lib/format";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Field from "../../../ui/Field.vue";
import Remote from "../../../ui/Remote.vue";
import Secret from "../../../ui/Secret.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../../useServer";
import { appType, isNode, isOctane } from "../app";
import { useApp } from "../useApp";

/** Who gets in: visitors through a password, people over SSH, and what the
 *  code itself may call. */
interface Agent {
  mode?: "public" | "protected";
  public?: boolean;
  prefix?: string;
  public_prefix?: string;
}
interface BasicAuth {
  enabled?: boolean;
  users?: string[];
  agent?: Agent | null;
}
const { server } = useServer();
const { app, name, key, path, data } = useApp();
const { run, isBusy } = useActions();
const auth = useServerData<BasicAuth>(data("basicauth"), (api) => api.get(path("basicauth")));
const errors = useFormErrors(["user", "password"]);
const form = reactive({ user: "admin", password: "" });
const wrong = computed(() => ({
  user: /^[A-Za-z0-9._-]{1,64}$/.test(form.user.trim()) ? null : "Letters, digits and . _ - only.",
  password: form.password === "" || (form.password.length >= 8 && form.password.length <= 128) ? null : "8 characters at least.",
}));
/** What was just set, to pass on. The server does not say it twice. */
const made = ref<{ user: string; password: string } | null>(null);
const again = [key, "apps"];

async function enable(): Promise<void> {
  if (wrong.value.user || wrong.value.password) return;
  const user = form.user.trim();
  const body = form.password ? { user, password: form.password } : { user };
  await run("basicauth", (api) => api.post(path("basicauth", "enable"), body, { timeout: 90 }), {
    label: "Ask for a password",
    done: "The site asks for a password",
    form: errors,
    refresh: [data("basicauth"), ...again],
    after: (reply) => {
      const password = str((reply.data as { password?: string } | undefined)?.password) || form.password;
      made.value = password ? { user, password } : null;
      form.password = "";
    },
  });
}
const disable = (): Promise<boolean> =>
  run("basicauth", (api) => api.post(path("basicauth", "disable"), undefined, { timeout: 90 }), {
    label: "Open the site",
    confirm: { title: `Open ${name} to everyone?`, body: `${str(app.value.domain)} no longer asks for a password.`, action: "Open the site", icon: LockOpen },
    done: "The site is open",
    refresh: [data("basicauth"), ...again],
    after: () => void (made.value = null),
  });
const agent = computed(() => auth.data.value?.agent ?? null);
const setAgent = (open: boolean): Promise<boolean> =>
  run("basicauth/agent", (api) => api.put(path("basicauth", "agent"), { mode: open ? "public" : "protected" }), {
    label: "Change what asks for the password",
    confirm: open ? undefined : { title: "Ask the webhook for the password too?", body: "Git providers and AI agents cannot send it, so pushes stop deploying and agents are refused.", action: "Ask it too", icon: Lock },
    done: open ? "The webhook gets in without the password" : "Everything asks for the password",
    refresh: [data("basicauth")],
  });

const isPhp = computed(() => !isNode(app.value) && !["laravel-rust", "laravel-go"].includes(appType(app.value)));
const functions = useServerData<{ functions?: string[]; suggested?: string[] }>(data("disable-functions"), (api) => api.get(path("disable-functions")), { immediate: isPhp.value });
const off = computed(() => functions.data.value?.functions ?? []);
const suggested = computed(() => (functions.data.value?.suggested ?? []).filter((fn) => !off.value.includes(fn)));
const typed = ref("");
const wanted = computed(() => [...new Set(typed.value.toLowerCase().split(/[\s,]+/).filter(Boolean))]);
const fnWrong = computed(() => {
  const bad = wanted.value.find((fn) => !/^[a-z_][a-z0-9_]{0,63}$/.test(fn));
  if (bad) return `${bad.slice(0, 40)} is not the name of a function.`;
  return new Set([...off.value, ...wanted.value]).size > 100 ? "100 functions at most." : null;
});
const fnErrors = useFormErrors();
const block = (list: string[]): Promise<boolean> =>
  run("functions", (api) => api.post(path("disable-functions"), { functions: list }), {
    label: "Block PHP functions",
    confirm: {
      title: `Block ${count(list.length, "function")} for ${name}?`,
      body: `${list.includes("proc_open") ? "proc_open is what Symfony Process uses, so image optimizers, Browsershot and sendmail stop working in web requests. " : ""}PHP restarts, and every app on the same version stops answering for a moment. Allowing one again takes a command on the server.`,
      action: "Block them",
      icon: Ban,
    },
    done: "The functions are blocked",
    form: fnErrors,
    refresh: [data("disable-functions")],
    after: () => void (typed.value = ""),
  });
const user = computed(() => str(app.value.user) || name);
</script>

<template>
  <Section title="Password for the site" description="For a site not everyone should see yet: a staging copy, a launch.">
    <template #actions><Status v-if="auth.data.value" :tone="auth.data.value.enabled ? 'ok' : 'idle'">{{ auth.data.value.enabled ? "Asks for a password" : "Open to everyone" }}</Status></template>
    <Remote v-slot="{ data: found }" :from="auth" what="The password" height="8rem" bare>
      <div v-if="found.enabled" class="space-y-4">
        <div v-if="made" class="border border-live/60">
          <p class="border-b px-3.5 py-2.5 text-[13px] font-medium">Pass this on now. The server does not show the password again.</p>
          <Secret label="User" :value="made.user" />
          <Secret label="Password" :value="made.password" masked />
        </div>
        <Details>
          <DetailRow :label="(found.users ?? []).length > 1 ? 'Users' : 'User'"><span class="font-mono text-[12.5px]">{{ (found.users ?? []).join(", ") || "None" }}</span><template #action><Button variant="outline" size="sm" :disabled="isBusy('basicauth')" @click="disable"><Spinner v-if="isBusy('basicauth')" class="size-3.5" />Open the site</Button></template></DetailRow>
          <DetailRow v-if="agent" label="Webhook and agents" :hint="agent.prefix ?? agent.public_prefix ?? '/cipi/'">
            <span class="text-muted-foreground">{{ agent.mode === "protected" ? "Asked for the password too, so pushes do not deploy." : "Get in without it. They have secrets of their own." }}</span>
            <template #action><Switch :model-value="agent.mode !== 'protected'" :disabled="isBusy('basicauth/agent')" aria-label="Let the webhook in without the password" @update:model-value="setAgent" /></template>
          </DetailRow>
        </Details>
      </div>
      <form v-else class="space-y-4" @submit.prevent="enable">
        <div class="grid gap-4 sm:grid-cols-2">
          <Field v-slot="{ id }" label="User" :error="wrong.user || errors.fields.value.user"><Input :id="id" v-model="form.user" class="font-mono text-[13px]" autocomplete="off" autocapitalize="none" /></Field>
          <Field v-slot="{ id }" label="Password" optional hint="Leave it empty and the server makes one." :error="wrong.password || errors.fields.value.password"><Input :id="id" v-model="form.password" type="password" class="font-mono text-[13px]" autocomplete="new-password" /></Field>
        </div>
        <InfoBanner v-if="errors.message.value" variant="destructive">{{ errors.message.value }}</InfoBanner>
        <Button type="submit" variant="outline" size="sm" :disabled="!!wrong.user || !!wrong.password || isBusy('basicauth')"><Spinner v-if="isBusy('basicauth')" class="size-3.5" />Ask for a password</Button>
      </form>
    </Remote>
  </Section>

  <Section title="SSH and SFTP" description="The app has a Linux user of its own, which sees only its own files.">
    <template v-if="server" #actions>
      <Button variant="outline" size="sm" @click="openSshOf(server, user, 'terminal')"><SquareTerminal /> Open a terminal</Button>
      <Button variant="outline" size="sm" @click="openSshOf(server, user, 'files')"><FolderTree /> Browse files</Button>
    </template>
    <Details>
      <DetailRow label="SSH"><CopyText :value="`ssh ${user}@${server?.ip ?? server?.hostname ?? 'your-server'}`" label="the SSH command" /></DetailRow>
      <DetailRow label="SFTP"><CopyText :value="`sftp://${user}@${server?.ip ?? server?.hostname ?? 'your-server'}`" label="the SFTP address" /></DetailRow>
      <DetailRow label="New password" hint="On the server"><CopyText :value="`sudo cipi app reset-password ${name}`" label="the command" /></DetailRow>
    </Details>
  </Section>

  <Section v-if="isPhp" title="Blocked PHP functions" description="What the code may not call in web requests, so that a break-in cannot start programs. Workers, artisan and cron keep them.">
    <template #actions><Status v-if="functions.data.value" :tone="off.length ? 'ok' : 'idle'">{{ off.length ? `${off.length} blocked` : "None" }}</Status></template>
    <Remote :from="functions" what="Blocked functions" height="7rem" bare>
      <div class="space-y-4">
        <InfoBanner v-if="isOctane(app)">Octane answers the requests of this app, and this list is for PHP-FPM. It does not reach them.</InfoBanner>
        <ul v-if="off.length" class="flex flex-wrap gap-1.5"><li v-for="fn in off" :key="fn" class="flex h-7 items-center border bg-muted px-2.5 font-mono text-[12.5px]">{{ fn }}</li></ul>
        <form class="space-y-3" @submit.prevent="wanted.length && !fnWrong && block(wanted)">
          <Field v-slot="{ id }" label="Block more" :error="fnWrong || fnErrors.message.value"><Input :id="id" v-model="typed" class="font-mono text-[13px]" placeholder="exec, shell_exec, system" autocomplete="off" autocapitalize="none" spellcheck="false" /></Field>
          <div class="flex flex-wrap gap-2">
            <Button type="submit" variant="outline" size="sm" :disabled="!wanted.length || !!fnWrong || isBusy('functions')"><Spinner v-if="isBusy('functions')" class="size-3.5" />Block</Button>
            <Button v-if="suggested.length" variant="ghost" size="sm" :disabled="isBusy('functions')" :title="suggested.join(', ')" @click="block(suggested)">Block the {{ suggested.length }} that start programs</Button>
          </div>
        </form>
      </div>
    </Remote>
    <template #note><span class="flex flex-wrap items-center gap-x-1.5">To allow one again, on the server: <CopyText :value="`sudo cipi ini disable remove <function> --app=${name}`" label="the command" /></span></template>
  </Section>
</template>
