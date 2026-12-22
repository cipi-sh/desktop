<script setup lang="ts">
import { ArrowUpRight, GitBranch, Pin, PinOff, Plus, Trash2 } from "lucide-vue-next";
import { computed, reactive, ref } from "vue";
import { RouterLink } from "vue-router";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Input from "@/components/ui/Input.vue";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { segment } from "../../../api";
import { count } from "../../../lib/format";
import Check from "../../../ui/Check.vue";
import Choices from "../../../ui/Choices.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Remote from "../../../ui/Remote.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../../useServer";
import { appType } from "../app";
import AppLink from "../../../ui/AppLink.vue";
import { useApp } from "../useApp";

/** Branches of the app's repository, each on an address of its own. */
interface Preview {
  name: string;
  branch?: string;
  url?: string;
  domain?: string;
  database?: string | null;
  webhook?: boolean;
  auto?: boolean;
  keep?: boolean;
}
const { id } = useServer();
const { app, name, path, data } = useApp();
const { run, isBusy } = useActions();
const previews = useServerData<{ server_domain?: string | null; previews?: Preview[] }>(data("previews"), (api) => api.get(path("previews")));
const domain = computed(() => previews.data.value?.server_domain || null);
const rows = computed(() => previews.data.value?.previews ?? []);
const again = [data("previews"), "apps", "dbs"];

const open = ref(false);
const errors = useFormErrors(["branch", "db"]);
type Database = "empty" | "copy" | "none";
const form = reactive<{ branch: string; db: Database; keep: boolean }>({ branch: "", db: "empty", keep: false });
/** Only a Laravel app cannot do without one. */
const databases = computed(() => [
  { value: "empty" as const, label: "A new, empty one", hint: "The deploy runs the migrations in it." },
  { value: "copy" as const, label: `A copy of the one of ${name}`, hint: "With all its data, so it takes as long as the database is large." },
  ...(appType(app.value) === "laravel" ? [] : [{ value: "none" as const, label: "None" }]),
]);
const wrong = computed(() => {
  const branch = form.branch.trim();
  if (branch === "") return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch) || branch.length > 190) return "Letters, digits and . _ - / only.";
  if (branch.includes("..")) return "A branch name has no two dots in a row.";
  if (branch === (app.value.branch || "main")) return `${name} deploys this branch itself. A preview is of another.`;
  return rows.value.some((row) => row.branch === branch) ? "This branch has a preview already." : null;
});
function start(): void {
  Object.assign(form, { branch: "", db: "empty", keep: false });
  errors.clear();
  open.value = true;
}
async function create(): Promise<void> {
  const branch = form.branch.trim();
  if (!branch || wrong.value) return;
  await run("previews", (api) => api.post(path("previews"), { branch, db: form.db, keep: form.keep }), { label: `Preview of ${branch}`, done: `${branch} has its preview`, form: errors, refresh: again, show: true, accepted: () => void (open.value = false) });
}
const keep = (row: Preview, on: boolean): Promise<boolean> =>
  run(`previews/${row.name}`, (api) => api.put(`/previews/${segment(row.name)}/keep`, { keep: on }), { label: on ? "Keep the preview" : "Do not keep the preview", done: on ? `${row.branch} stays when its branch is deleted` : `${row.branch} goes with its branch`, refresh: [data("previews")] });
const remove = (row: Preview): Promise<boolean> =>
  run(`previews/${row.name}`, (api) => api.delete(`/previews/${segment(row.name)}`), {
    label: `Delete the preview of ${row.branch}`,
    confirm: { title: `Delete the preview of ${row.branch}?`, body: `${row.name} goes with its address, its certificate, its database and its files. The branch stays.`, action: "Delete preview" },
    done: `The preview of ${row.branch} is gone`,
    refresh: again,
  });
const visit = (row: Preview): Promise<boolean> => toastOnError("Could not open the browser", () => openInBrowser(row.url ?? `https://${row.domain}`));
</script>

<template>
  <Section title="Previews" description="A branch of the repository on an address of its own, with its own database. It deploys at every push, and goes when the branch is deleted." flush :count="rows.length || undefined">
    <template #actions><Button variant="outline" size="sm" :disabled="!domain" @click="start"><Plus /> New preview</Button></template>
    <Remote :from="previews" what="Previews" height="12rem" bare>
      <EmptyState class="!border-0" v-if="!domain && rows.length === 0" :icon="GitBranch" title="Previews need a domain of the server" description="Such as *.example.com, with a wildcard DNS record that points here. Each preview gets a name under it.">
        <RouterLink v-slot="{ navigate }" :to="`/servers/${id}/domain`" custom><Button variant="outline" size="sm" @click="navigate">Set the domain</Button></RouterLink>
      </EmptyState>
      <EmptyState class="!border-0" v-else-if="rows.length === 0" :icon="GitBranch" title="No previews" :description="`Make one from a branch, to see it before it is merged. It answers on ${name}-branch-xxxxx.${domain}.`">
        <Button variant="outline" size="sm" @click="start"><Plus /> New preview</Button>
      </EmptyState>
      <ul v-else>
        <li v-for="row in rows" :key="row.name" class="flex min-h-[56px] items-center gap-4 border-b px-5 py-2 text-[13px] last:border-b-0">
          <div class="w-[26%] min-w-0">
            <p class="truncate font-mono text-[12.5px]" :title="row.branch">{{ row.branch }}</p>
            <AppLink :app="row.name" class="text-xs" />
          </div>
          <div class="min-w-0 flex-1">
            <button type="button" class="inline-flex max-w-full items-center gap-1 font-mono text-[12.5px] hover:text-brand focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" :title="`Open ${row.domain}`" @click="visit(row)"><span class="truncate">{{ row.domain }}</span><ArrowUpRight class="size-3.5 shrink-0 text-faint" /></button>
            <p class="truncate text-xs text-muted-foreground">{{ row.database ? `Database ${row.database}` : "No database" }}{{ row.keep ? ". Stays without its branch" : "" }}</p>
          </div>
          <Status class="w-32 shrink-0" :tone="!row.webhook ? 'warn' : row.auto === false ? 'idle' : 'ok'" :title="row.webhook ? undefined : 'Cipi could not add a webhook for it. Deploy it from its own page.'">{{ !row.webhook ? "Deploy by hand" : row.auto === false ? "Pushes off" : "On every push" }}</Status>
          <RowMenu
            :name="row.branch ?? row.name"
            :busy="isBusy(`previews/${row.name}`)"
            :actions="[
              { label: row.keep ? 'Let it go with its branch' : 'Keep it without its branch', icon: row.keep ? PinOff : Pin, run: () => void keep(row, !row.keep) },
              { label: 'Delete preview', icon: Trash2, danger: true, run: () => void remove(row) },
            ]"
          />
        </li>
      </ul>
    </Remote>
    <template v-if="rows.length" #note>{{ count(rows.length, "preview") }} on this server. Each is an app: its page has its logs, its .env and its deploys.</template>
  </Section>

  <FormDialog v-model:open="open" title="New preview" action="Create preview" width="lg" :busy="isBusy('previews')" :disabled="!form.branch.trim() || !!wrong" :errors="errors" @submit="create">
    <Field v-slot="{ id: field }" label="Branch" :error="wrong || errors.fields.value.branch" :hint="`Any but ${app.branch || 'main'}, pushed to the repository already.`"><Input :id="field" v-model="form.branch" class="font-mono text-[13px]" placeholder="feature/new-cart" autocomplete="off" autocapitalize="none" spellcheck="false" /></Field>
    <div>
      <p class="mb-1.5 text-[13px] font-medium">Database</p>
      <Choices v-model="form.db" label="Database" :options="databases" />
    </div>
    <Check v-model="form.keep" label="Keep it when the branch is deleted" />
    <p class="text-xs leading-relaxed text-muted-foreground">It is made like {{ name }}, with the same PHP, build and .env, but a key, a domain and a database of its own. Its environment is <code class="font-mono">preview</code>, so a cipi-preview.yml in the repository counts for it.</p>
  </FormDialog>
</template>
