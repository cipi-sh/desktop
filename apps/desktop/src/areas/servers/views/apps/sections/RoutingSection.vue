<script setup lang="ts">
import { ArrowRight, Pencil, Plus, X } from "lucide-vue-next";
import { computed, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { str } from "../../../lib/format";
import Check from "../../../ui/Check.vue";
import { confirm } from "../../../ui/confirm";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import NginxCard from "../routing/NginxCard.vue";
import { CODES, describe, pathProblem, pathTargetProblem, proxyProblems, targetProblem, type PathRedirect, type Proxy, type Redirects } from "../routing/rules";
import { useApp } from "../useApp";

/** Where a request goes: elsewhere, to another service, or through rules of
 *  one's own. The server applies each change at once and answers with it. */
const { app, key, path, data, name } = useApp();
const { run, isBusy } = useActions();
const redirects = useServerData<Redirects>(data("redirects"), (api) => api.get(path("redirects")));
const proxies = useServerData<{ proxies?: Proxy[] }>(data("proxies"), (api) => api.get(path("proxies")));

const whole = computed(() => redirects.data.value?.redirect ?? null);
const paths = computed(() => redirects.data.value?.redirects ?? []);
const hosts = computed(() => [str(app.value.domain), ...(app.value.aliases ?? [])].map((host) => host.toLowerCase()));
const took = (reply: { data?: unknown }): void => redirects.mutate((reply.data ?? {}) as Redirects);
const tookProxies = (reply: { data?: unknown }): void => proxies.mutate((reply.data ?? {}) as { proxies?: Proxy[] });
const again = [key, "apps"];

const wholeErrors = useFormErrors(["to", "code"]);
const site = reactive({ to: "", code: "301", keep: true });
watch(
  whole,
  (now) => Object.assign(site, { to: str(now?.to), code: str(now?.code) || "301", keep: now?.keep_path !== false }),
  { immediate: true },
);
const siteChanged = computed(() => site.to.trim() !== str(whole.value?.to) || site.code !== (str(whole.value?.code) || "301") || site.keep !== (whole.value?.keep_path !== false));
const siteWrong = computed(() => (site.to.trim() ? targetProblem(site.to, hosts.value) : null));

async function saveSite(): Promise<void> {
  if (!site.to.trim() || siteWrong.value) return;
  if (!whole.value?.enabled && !(await confirm({ title: `Send all of ${name} elsewhere?`, body: `Every visitor of ${str(app.value.domain)} goes to ${site.to.trim()} from now on. The app keeps running behind it.`, action: "Redirect it" }))) return;
  await run("redirect", (api) => api.put(path("redirect"), { to: site.to.trim(), code: Number(site.code), keep_path: site.keep }), { label: "Redirect the site", done: "The site redirects", form: wholeErrors, refresh: again, after: took });
}
const toggleSite = (on: boolean): Promise<boolean> =>
  run("redirect", (api) => api.post(path("redirect", on ? "enable" : "disable")), { label: on ? "Turn the redirect on" : "Turn the redirect off", done: on ? "The site redirects" : "Visitors see the app again", refresh: again, after: took });
async function removeSite(): Promise<void> {
  if (await confirm({ title: "Remove the redirect of the site?", body: "Visitors see the app again.", action: "Remove redirect" }))
    await run("redirect", (api) => api.delete(path("redirect")), { label: "Remove the redirect", done: "Redirect removed", refresh: again, after: took });
}

const pathOpen = ref(false);
const pathErrors = useFormErrors(["from", "to", "code"]);
const rule = reactive({ from: "", to: "", code: "301", keep: true, old: "" });
const ruleWrong = computed(() => ({ from: rule.from ? pathProblem(rule.from) : null, to: rule.to ? pathTargetProblem(rule.to) : null }));
const ruleReady = computed(() => pathProblem(rule.from) === null && pathTargetProblem(rule.to) === null);
function editPath(row?: PathRedirect): void {
  Object.assign(rule, { from: row?.from ?? "", to: str(row?.to), code: str(row?.code) || "301", keep: row?.keep_path !== false, old: row?.from ?? "" });
  pathErrors.clear();
  pathOpen.value = true;
}
async function savePath(): Promise<void> {
  if (!ruleReady.value) return;
  const { old } = rule;
  const body = { from: rule.from.trim(), to: rule.to.trim(), code: Number(rule.code), keep_path: rule.keep };
  // The server keeps one rule per path: a new path means the old rule goes.
  await run("redirects", (api) => api.post(path("redirects"), body), {
    label: "Save the redirect",
    done: `${body.from} redirects`,
    form: pathErrors,
    after: (reply) => {
      took(reply);
      pathOpen.value = false;
      if (old && old !== body.from) void run("redirects", (api) => api.delete(path("redirects"), { body: { from: old } }), { label: `Remove ${old}`, after: took });
    },
  });
}
async function removePath(row: PathRedirect): Promise<void> {
  if (await confirm({ title: `Remove the redirect of ${row.from}?`, body: `Visitors of ${row.from} see the app again.`, action: "Remove redirect" }))
    await run("redirects", (api) => api.delete(path("redirects"), { body: { from: row.from } }), { label: `Remove ${row.from}`, done: "Redirect removed", after: took });
}

const proxyOpen = ref(false);
const proxyErrors = useFormErrors(["prefix", "upstream", "timeout"]);
const proxy = reactive({ prefix: "", upstream: "", strip: false, host: false, timeout: "60", stream: false, old: "" });
const proxyWrong = computed(() => proxyProblems(proxy));
const proxyReady = computed(() => Object.values(proxyWrong.value).every((problem) => !problem));
function editProxy(row?: Proxy): void {
  Object.assign(proxy, { prefix: row?.prefix ?? "", upstream: str(row?.upstream), strip: row?.strip_prefix === true, host: row?.preserve_host === true, timeout: str(row?.timeout) || "60", stream: row?.buffering === false, old: row?.prefix ?? "" });
  proxyErrors.clear();
  proxyOpen.value = true;
}
async function saveProxy(): Promise<void> {
  if (!proxyReady.value) return;
  const { old } = proxy;
  const body = { prefix: proxy.prefix.trim(), upstream: proxy.upstream.trim(), strip_prefix: proxy.strip, preserve_host: proxy.host, timeout: Number(proxy.timeout), buffering: !proxy.stream };
  await run("proxies", (api) => api.post(path("proxies"), body), {
    label: "Save the proxy",
    done: `${body.prefix} goes to ${body.upstream}`,
    form: proxyErrors,
    after: (reply) => {
      tookProxies(reply);
      proxyOpen.value = false;
      if (old && old.replace(/\/?$/, "/") !== body.prefix.replace(/\/?$/, "/")) void run("proxies", (api) => api.delete(path("proxies"), { body: { prefix: old } }), { label: `Remove ${old}`, after: tookProxies });
    },
  });
}
async function removeProxy(row: Proxy): Promise<void> {
  if (await confirm({ title: `Remove the proxy of ${row.prefix}?`, body: `${row.prefix} is answered by the app again.`, action: "Remove proxy" }))
    await run("proxies", (api) => api.delete(path("proxies"), { body: { prefix: row.prefix } }), { label: `Remove ${row.prefix}`, done: "Proxy removed", after: tookProxies });
}
const manners = (row: Proxy): string =>
  [`${row.timeout ?? 60} s`, row.strip_prefix ? "prefix taken off" : "", row.preserve_host ? "same Host" : "", row.buffering === false ? "streamed" : ""].filter(Boolean).join(", ");
</script>

<template>
  <Section title="Path redirects" description="Old addresses that moved." flush :count="paths.length || undefined">
    <template #actions><Button variant="outline" size="sm" :disabled="!redirects.data.value" @click="editPath()"><Plus /> Add redirect</Button></template>
    <Remote :from="redirects" what="Redirects" height="5rem" bare>
      <p v-if="paths.length === 0" class="px-5 py-5 text-[13px] text-muted-foreground">No redirects. Send <code class="font-mono text-[12.5px]">/blog/</code> to another site, or an old page to its new address.</p>
      <ul v-else>
        <li v-for="row in paths" :key="row.from" class="group flex min-h-[52px] items-center gap-4 border-b px-5 py-2 text-[13px] last:border-b-0">
          <div class="min-w-0 flex-1">
            <p class="flex min-w-0 items-center gap-2 font-mono text-[12.5px]"><span class="max-w-[45%] shrink-0 truncate" :title="row.from">{{ row.from }}</span><ArrowRight class="size-3.5 shrink-0 text-faint" /><span class="truncate" :title="row.to">{{ row.to }}</span></p>
            <p class="mt-0.5 text-xs text-muted-foreground">{{ describe(row) }}</p>
          </div>
          <Button variant="ghost" size="icon" class="size-8 text-muted-foreground" :aria-label="`Change ${row.from}`" title="Change" @click="editPath(row)"><Pencil /></Button>
          <Button variant="ghost" size="icon" class="-ml-3 size-8 text-muted-foreground hover:text-destructive" :disabled="isBusy('redirects')" :aria-label="`Remove ${row.from}`" title="Remove" @click="removePath(row)"><X /></Button>
        </li>
      </ul>
    </Remote>
  </Section>

  <Section title="Proxies" description="Paths another service answers, such as a Node process on this server." flush :count="proxies.data.value?.proxies?.length || undefined">
    <template #actions><Button variant="outline" size="sm" :disabled="!proxies.data.value" @click="editProxy()"><Plus /> Add proxy</Button></template>
    <Remote v-slot="{ data: found }" :from="proxies" what="Proxies" height="5rem" bare>
      <p v-if="!found.proxies?.length" class="px-5 py-5 text-[13px] text-muted-foreground">No proxies. All paths are answered by {{ name }}.</p>
      <ul v-else>
        <li v-for="row in found.proxies" :key="row.prefix" class="flex min-h-[52px] items-center gap-4 border-b px-5 py-2 text-[13px] last:border-b-0">
          <div class="min-w-0 flex-1">
            <p class="flex min-w-0 items-center gap-2 font-mono text-[12.5px]"><span class="max-w-[45%] shrink-0 truncate">{{ row.prefix }}</span><ArrowRight class="size-3.5 shrink-0 text-faint" /><span class="truncate" :title="row.upstream">{{ row.upstream }}</span></p>
            <p class="mt-0.5 text-xs text-muted-foreground">{{ manners(row) }}</p>
          </div>
          <Button variant="ghost" size="icon" class="size-8 text-muted-foreground" :aria-label="`Change ${row.prefix}`" title="Change" @click="editProxy(row)"><Pencil /></Button>
          <Button variant="ghost" size="icon" class="-ml-3 size-8 text-muted-foreground hover:text-destructive" :disabled="isBusy('proxies')" :aria-label="`Remove ${row.prefix}`" title="Remove" @click="removeProxy(row)"><X /></Button>
        </li>
      </ul>
    </Remote>
  </Section>

  <Section title="Send the whole site elsewhere" description="For a site that moved or closed. Its certificate keeps renewing meanwhile.">
    <template #actions><Status v-if="whole" :tone="whole.enabled ? 'ok' : 'idle'">{{ whole.enabled ? "Redirects" : "Saved, off" }}</Status></template>
    <Remote :from="redirects" what="The redirect of the site" height="6rem" bare>
      <form class="space-y-4" @submit.prevent="saveSite">
        <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_240px]">
          <Field v-slot="{ id }" label="New address" :error="siteWrong || wholeErrors.fields.value.to || wholeErrors.message.value"><Input :id="id" v-model="site.to" class="font-mono text-[13px]" placeholder="https://new.example.com" /></Field>
          <Field v-slot="{ id }" label="Kind"><Select :id="id" v-model="site.code" class="h-9 w-full" :options="CODES" /></Field>
        </div>
        <Check v-model="site.keep" label="Keep the path" hint="/shoes on this site goes to /shoes on the new one." />
        <div class="flex gap-2">
          <Button type="submit" variant="outline" size="sm" :disabled="!site.to.trim() || !!siteWrong || (!!whole && !siteChanged) || isBusy('redirect')"><Spinner v-if="isBusy('redirect')" class="size-3.5" />{{ whole ? "Save" : "Redirect the site" }}</Button>
          <template v-if="whole">
            <Button variant="outline" size="sm" :disabled="isBusy('redirect')" @click="toggleSite(!whole.enabled)">{{ whole.enabled ? "Turn off" : "Turn on" }}</Button>
            <Button variant="ghost" size="sm" :disabled="isBusy('redirect')" @click="removeSite">Remove</Button>
          </template>
        </div>
      </form>
    </Remote>
  </Section>

  <NginxCard />

  <FormDialog v-model:open="pathOpen" :title="rule.old ? 'Change the redirect' : 'Add a redirect'" :action="rule.old ? 'Save' : 'Add redirect'" :busy="isBusy('redirects')" :disabled="!ruleReady" :errors="pathErrors" @submit="savePath">
    <Field v-slot="{ id }" label="From" :error="ruleWrong.from || pathErrors.fields.value.from" hint="With / at the end it covers everything under it."><Input :id="id" v-model="rule.from" class="font-mono text-[13px]" placeholder="/blog/" maxlength="512" /></Field>
    <Field v-slot="{ id }" label="To" :error="ruleWrong.to || pathErrors.fields.value.to"><Input :id="id" v-model="rule.to" class="font-mono text-[13px]" placeholder="https://blog.example.com/" maxlength="2048" /></Field>
    <Field v-slot="{ id }" label="Kind"><Select :id="id" v-model="rule.code" class="h-9 w-full" :options="CODES" /></Field>
    <Check v-if="rule.from.trim().endsWith('/')" v-model="rule.keep" label="Keep the rest of the path" :hint="`${rule.from.trim()}hello goes to ${rule.to.trim().replace(/\/$/, '') || 'the new address'}/hello.`" />
  </FormDialog>

  <FormDialog v-model:open="proxyOpen" :title="proxy.old ? 'Change the proxy' : 'Add a proxy'" :action="proxy.old ? 'Save' : 'Add proxy'" :busy="isBusy('proxies')" :disabled="!proxyReady" :errors="proxyErrors" @submit="saveProxy">
    <Field v-slot="{ id }" label="Path" :error="(proxy.prefix && proxyWrong.prefix) || proxyErrors.fields.value.prefix"><Input :id="id" v-model="proxy.prefix" class="font-mono text-[13px]" placeholder="/api/" maxlength="512" /></Field>
    <Field v-slot="{ id }" label="Answered by" :error="(proxy.upstream && proxyWrong.upstream) || proxyErrors.fields.value.upstream" hint="Not the ports Cipi uses itself: databases, Valkey and the other apps."><Input :id="id" v-model="proxy.upstream" class="font-mono text-[13px]" placeholder="http://127.0.0.1:3000" maxlength="2048" /></Field>
    <Field v-slot="{ id }" label="Give up after (seconds)" :error="proxyWrong.timeout || proxyErrors.fields.value.timeout"><Input :id="id" v-model="proxy.timeout" class="w-32 font-mono text-[13px]" inputmode="numeric" maxlength="4" /></Field>
    <Check v-model="proxy.strip" label="Take the path off" :hint="`The service gets /users, not ${(proxy.prefix.trim() || '/api').replace(/\/$/, '')}/users.`" />
    <Check v-model="proxy.host" label="Send the domain of this site" hint="As the Host header, in place of the service's own." />
    <Check v-model="proxy.stream" label="Stream the answer" hint="For server-sent events and long downloads." />
  </FormDialog>
</template>
