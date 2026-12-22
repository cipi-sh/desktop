<script setup lang="ts">
import { ChevronDown, ChevronRight } from "lucide-vue-next";
import { computed, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";

import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../../api";
import { str } from "../../../lib/format";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import { useActions, useFormErrors, useServer, type FormErrors } from "../../../useServer";
import { APP_TYPES, engineLabel, sharedByType, type App, type AppType } from "../app";
import { BUILD_PLACEHOLDER, ENVIRONMENTS, fieldOf } from "../rules";
import { useRuntimes } from "../useRuntimes";
import { draftOf, forget } from "./draft";
import { asks, CLUES, emptyForm, KINDS, LAYOUTS, NODE_MODES, payload, preferredEngine, PRESETS, problems, suggestUser, type AppForm, type Layout } from "./form";

/**
 * Creates an app of any type. The type decides what is asked; what most apps
 * need comes first, the rest waits under "More options". What was typed stays
 * until the server has made the app, since that can still fail.
 */
const props = defineProps<{ open: boolean; apps: readonly App[] }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const { id, server } = useServer();
const router = useRouter();
const { run } = useActions();
const { php, node, engines, load } = useRuntimes();
const form = reactive<AppForm>(draftOf(id));
const errors = useFormErrors(["user", "domain", "env", "repository", "branch", "php", "engine", "db", "docroot"]);
const touched = reactive(new Set<keyof AppForm>());
const more = ref(false);
const sending = ref(false);
const tried = ref(false);

const need = computed(() => asks(form));
const wrong = computed(() => problems(form, props.apps));
const preset = computed(() => PRESETS[form.preset]);
const engineOptions = computed(() => engines.value.map((e) => ({ value: e.engine, label: engineLabel(e.engine, engines.value) })));
const engineName = computed(() => engineOptions.value.find((e) => e.value === form.engine)?.label ?? "the server's database");
const nodeOptions = computed(() => [{ value: "", label: node.value.standard ? `Server default (${node.value.standard})` : "Server default" }, ...node.value.majors.map((major) => ({ value: major, label: `Node ${major}` }))]);
const presetOptions = [{ value: "", label: "Something else" }, ...Object.entries(PRESETS).map(([value, { label }]) => ({ value, label }))];
const layoutOptions = Object.entries(LAYOUTS).map(([value, { label }]) => ({ value, label }));
const ADVANCED: readonly (keyof AppForm)[] = ["assets", "sharedDirs", "health", "goMain", "build"];

/** A field's own problem, once it was left or the form was sent; before that,
 *  what the server refused about it. */
function error(field: keyof AppForm): string | null {
  const known = wrong.value[field];
  if (known && (touched.has(field) || tried.value)) return known;
  return errors.fields.value[field] ?? null;
}
const leave = (field: keyof AppForm): void => {
  if (String(form[field]).trim() !== "") touched.add(field);
};

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    errors.clear();
    tried.value = false;
    void load();
  },
  { immediate: true },
);

/** The server's own choices, until one is made here. */
watch(
  [() => php.value.current, () => props.open],
  () => {
    if (!php.value.current.includes(form.php)) form.php = php.value.current.includes(php.value.standard) ? php.value.standard : (php.value.current[0] ?? "");
  },
  { immediate: true },
);
watch(
  [() => form.kind, engines],
  () => {
    form.engine = preferredEngine(form.kind, engines.value);
  },
  { immediate: true },
);
watch(
  () => form.preset,
  (chosen) => {
    if (PRESETS[chosen]) form.mode = PRESETS[chosen].mode;
  },
);
watch(
  () => form.repository,
  (now, before) => {
    if (form.user === "" || form.user === suggestUser(before)) form.user = suggestUser(now);
  },
);

/** What the server refused, beside the field it speaks of. */
const refusals: FormErrors = {
  ...errors,
  set(refusal) {
    const field = Object.keys(refusal.errors).length ? null : fieldOf(refusal.message, CLUES);
    if (field) errors.fields.value = { [field]: refusal.message };
    else errors.set(refusal);
  },
};

async function submit(): Promise<void> {
  tried.value = true;
  if (Object.keys(wrong.value).length) {
    if (ADVANCED.some((field) => wrong.value[field])) more.value = true;
    return;
  }
  const name = form.user.trim();
  sending.value = true;
  await run(`create/${name}`, (api) => api.post("/apps", payload(form, engines.value.map((e) => e.engine))), {
    label: `Create ${name}`,
    done: `${name} is ready`,
    refresh: ["apps", "deploys", "dbs"],
    show: true,
    form: refusals,
    accepted: () => emit("update:open", false),
    after: () => {
      forget(id);
      Object.assign(form, emptyForm());
      touched.clear();
      const here = router.currentRoute.value;
      if (here.params.server === id && here.name === "server-apps") void router.push(`/servers/${id}/apps/${segment(name)}`);
    },
  });
  sending.value = false;
}

const choose = (kind: AppType): void => {
  form.kind = kind;
  tried.value = false;
};
</script>

<template>
  <FormDialog :open="open" title="New app" action="Create app" width="xl" :busy="sending" :errors="errors" @update:open="emit('update:open', $event)" @submit="submit">
    <div class="grid min-h-[430px] grid-cols-[212px_minmax(0,1fr)] gap-7">
      <fieldset class="-ml-2">
        <legend class="eyebrow mb-2 px-2">Type</legend>
        <label
          v-for="kind in KINDS"
          :key="kind.value"
          class="block cursor-pointer border-l-2 px-3 py-2 focus-within:ring-1 focus-within:ring-ring"
          :class="form.kind === kind.value ? 'border-live bg-selected' : 'border-transparent hover:bg-secondary'"
        >
          <input type="radio" name="app-type" class="sr-only" :value="kind.value" :checked="form.kind === kind.value" @change="choose(kind.value)" />
          <span class="block text-[13px] font-medium">{{ kind.label }}</span>
          <span class="mt-0.5 block text-xs leading-snug text-muted-foreground">{{ kind.text }}</span>
        </label>
      </fieldset>

      <div class="space-y-4">
        <div>
          <Field v-slot="{ id: field, describedBy }" label="Git repository" :optional="!need.repositoryRequired" :error="error('repository')" :hint="need.repositoryRequired || form.repository ? undefined : 'Without one you upload the files over SFTP, with the login shown when the app is ready.'">
            <Input :id="field" v-model="form.repository" class="font-mono text-[13px]" :placeholder="form.isPublic ? 'https://github.com/acme/shop' : 'git@github.com:acme/shop.git'" :aria-describedby="describedBy" autofocus @blur="leave('repository')" />
          </Field>
          <Check v-if="form.repository.trim()" v-model="form.isPublic" class="mt-2.5" label="It is a public repository of somebody else" hint="Read over https without a deploy key. Pushes to it do not deploy." />
        </div>

        <div class="grid grid-cols-2 gap-4">
          <Field v-slot="{ id: field, describedBy }" label="Name" :error="error('user')" hint="Also its Linux user and its folder.">
            <Input :id="field" v-model="form.user" class="font-mono text-[13px]" placeholder="shop" maxlength="32" :aria-describedby="describedBy" @blur="leave('user')" />
          </Field>
          <Field v-slot="{ id: field, describedBy }" label="Domain" :error="error('domain')" :hint="server?.ip ? `Point its DNS at ${server.ip} to get a certificate.` : undefined">
            <Input :id="field" v-model="form.domain" class="font-mono text-[13px]" placeholder="shop.example.com" :aria-describedby="describedBy" @blur="leave('domain')" />
          </Field>
          <Field v-if="form.repository.trim() || need.repositoryRequired" v-slot="{ id: field, describedBy }" label="Branch" optional :error="error('branch')" hint="Empty for the repository's own.">
            <Input :id="field" v-model="form.branch" class="font-mono text-[13px]" placeholder="main" maxlength="64" :aria-describedby="describedBy" @blur="leave('branch')" />
          </Field>
          <Field v-slot="{ id: field, describedBy }" label="Environment" :error="error('env')">
            <Input :id="field" v-model="form.env" class="font-mono text-[13px]" list="app-environments" maxlength="32" :aria-describedby="describedBy" @blur="leave('env')" />
            <datalist id="app-environments"><option v-for="env in ENVIRONMENTS" :key="env" :value="env" /></datalist>
          </Field>
        </div>

        <div class="grid grid-cols-2 gap-4 border-t pt-4">
          <Field v-if="need.php" v-slot="{ id: field }" label="PHP" :error="error('php')">
            <Select :id="field" v-model="form.php" class="h-9 w-full" :options="php.current.map((version) => ({ value: version, label: `PHP ${version}` }))" />
          </Field>
          <template v-if="need.node">
            <Field v-slot="{ id: field }" label="Framework">
              <Select :id="field" v-model="form.preset" class="h-9 w-full" :options="presetOptions" />
            </Field>
            <Field v-slot="{ id: field }" label="Node version">
              <Select :id="field" v-model="form.nodeVersion" class="h-9 w-full" :options="nodeOptions" />
            </Field>
            <Field class="col-span-2" label="Served as" :hint="form.mode === 'ssr' ? 'A Node process that answers every request, kept running by Cipi.' : form.mode === 'spa' ? 'The built files, with every address answered by index.html.' : 'The built files, one per address.'">
              <SegmentedControl :model-value="form.mode" :options="NODE_MODES" variant="plain" size="md" aria-label="Served as" @update:model-value="form.mode = $event as AppForm['mode']" />
            </Field>
            <Field v-if="form.mode === 'ssr'" v-slot="{ id: field }" class="col-span-2" label="Start command" :hint="preset ? undefined : 'It gets the port to listen on in PORT.'">
              <Input :id="field" v-model="form.start" class="font-mono text-[13px]" :placeholder="preset?.start || 'npm run start'" />
            </Field>
            <Field v-else v-slot="{ id: field }" class="col-span-2" label="Output folder" hint="Where the build leaves the files.">
              <Input :id="field" v-model="form.output" class="font-mono text-[13px]" :placeholder="preset?.output || 'dist'" />
            </Field>
          </template>
          <Field v-if="form.kind === 'wordpress'" v-slot="{ id: field }" label="Layout" :hint="LAYOUTS[form.layout].text">
            <Select :id="field" :model-value="form.layout" class="h-9 w-full" :options="layoutOptions" @update:model-value="form.layout = $event as Layout" />
          </Field>
          <Field v-if="need.docroot" v-slot="{ id: field, describedBy }" label="Public folder" optional :error="error('docroot')" :hint="form.kind === 'symfony' ? 'public when empty.' : 'Empty for the root of the site.'">
            <Input :id="field" v-model="form.docroot" class="font-mono text-[13px]" placeholder="public" :aria-describedby="describedBy" @blur="leave('docroot')" />
          </Field>
          <Field v-if="need.engine && engineOptions.length > 1" v-slot="{ id: field }" label="Database" :hint="need.compiled && form.engine !== 'pgsql' ? 'PostgreSQL suits these apps best.' : undefined">
            <Select :id="field" v-model="form.engine" class="h-9 w-full" :options="engineOptions" />
          </Field>
          <template v-if="need.database !== 'own'">
            <Field v-if="!form.noDb || need.database === 'named'" v-slot="{ id: field, describedBy }" label="Database name" optional :error="error('db')" :hint="need.database === 'named' ? 'Name one to have it made with the app.' : `${form.user || 'The app\'s name'} when empty.`">
              <Input :id="field" v-model="form.db" class="font-mono text-[13px]" :placeholder="form.user || 'shop'" maxlength="64" :aria-describedby="describedBy" @blur="leave('db')" />
            </Field>
            <Check v-if="need.database === 'optional'" v-model="form.noDb" class="col-span-2" label="No database" hint="The app keeps its data elsewhere, or has none." />
          </template>
        </div>
        <p v-if="need.database === 'own' && engineOptions.length === 1" class="text-xs text-muted-foreground">Cipi makes its {{ engineName }} database and writes the login into its .env.</p>
        <p v-else-if="need.engine && engines.length === 0" class="text-xs text-muted-foreground">This server has no database of its own. Write the login of yours into the .env once the app is there.</p>

        <Check v-if="form.kind === 'laravel'" v-model="form.octane" label="Serve it with Octane" hint="FrankenPHP keeps the app in memory. The repository needs laravel/octane." />
        <template v-if="form.kind === 'symfony'">
          <Check v-model="form.worker" label="Messenger worker" hint="Handles the messages of the async transport." />
          <Check v-model="form.messengerScheduler" label="Scheduler worker" hint="For apps that use the Symfony Scheduler." />
        </template>
        <div v-if="need.compiled" class="space-y-3">
          <Check v-model="form.queue" label="Queue worker" />
          <Check v-model="form.scheduler" label="Scheduler" />
          <Check v-model="form.ssr" label="Render Inertia pages on the server" hint="A Node process beside the app." />
        </div>

        <div class="border-t pt-3">
          <button type="button" class="-mx-1 inline-flex items-center gap-1 px-1 py-1 text-[13px] font-medium text-muted-foreground hover:text-foreground" :aria-expanded="more" @click="more = !more">
            <component :is="more ? ChevronDown : ChevronRight" class="size-4" aria-hidden="true" /> More options
          </button>
          <div v-if="more" class="mt-3 space-y-4">
            <Field v-if="need.assets" v-slot="{ id: field, describedBy }" label="Front-end build" optional :error="error('assets')" hint="Runs inside every deploy, before the new release goes live.">
              <Input :id="field" v-model="form.assets" class="font-mono text-[13px]" :placeholder="BUILD_PLACEHOLDER" :aria-describedby="describedBy" @blur="leave('assets')" />
            </Field>
            <Field v-if="need.node || need.compiled" v-slot="{ id: field, describedBy }" :label="need.compiled ? 'Front-end build' : 'Build command'" optional :error="error('build')">
              <Input :id="field" v-model="form.build" class="font-mono text-[13px]" placeholder="npm run build" :aria-describedby="describedBy" @blur="leave('build')" />
            </Field>
            <Field v-if="form.kind === 'laravel-go'" v-slot="{ id: field, describedBy }" label="Main package" optional :error="error('goMain')" hint="When it is not at the root of the repository.">
              <Input :id="field" v-model="form.goMain" class="font-mono text-[13px]" placeholder="./cmd/server" :aria-describedby="describedBy" @blur="leave('goMain')" />
            </Field>
            <Field v-if="need.compiled" v-slot="{ id: field }" label="Node version" hint="For the front-end build.">
              <Select :id="field" v-model="form.nodeVersion" class="h-9 w-full" :options="nodeOptions" />
            </Field>
            <Field v-if="need.ownServer" v-slot="{ id: field, describedBy }" label="Health path" optional :error="error('health')" hint="Asked before a new release gets the visitors. It must answer without an error.">
              <Input :id="field" v-model="form.health" class="font-mono text-[13px]" :placeholder="need.compiled ? '/up' : '/'" :aria-describedby="describedBy" @blur="leave('health')" />
            </Field>
            <Field v-if="need.sharedDirs" v-slot="{ id: field, describedBy }" label="Folders to keep between releases" optional :error="error('sharedDirs')" :hint="`Where the app writes files while it runs. ${sharedByType(form.kind) ? `${sharedByType(form.kind)} always stays.` : 'A deploy replaces all the others.'}`">
              <Input :id="field" v-model="form.sharedDirs" class="font-mono text-[13px]" placeholder="public/uploads, var/data" :aria-describedby="describedBy" @blur="leave('sharedDirs')" />
            </Field>
            <Check v-if="need.ownServer" v-model="form.recreate" label="Stop the old release before starting the new one" hint="For an app that must never run twice at once, such as one that writes to SQLite. Visitors wait a moment at every deploy." />
          </div>
        </div>
      </div>
    </div>
    <template #footer-start>{{ tried && Object.keys(wrong).length ? "Some fields need your attention." : `On ${str(server?.name) || "this server"}` }}</template>
  </FormDialog>
</template>
