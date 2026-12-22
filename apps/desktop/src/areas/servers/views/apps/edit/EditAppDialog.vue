<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../../api";
import Check from "../../../ui/Check.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import { isNode, sharedByType, appType, type App } from "../app";
import { NODE_MODES } from "../create/form";
import { ENVIRONMENTS } from "../rules";
import { useRuntimes } from "../useRuntimes";
import { changes, consequences, editable, editOf, editProblems, type EditForm, type NodeInfo } from "./form";

/** Changes the settings of an app. Only what differs is sent, and what follows
 *  from it is said before. */
const props = defineProps<{ open: boolean; app: App }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const { run, isBusy } = useActions();
const { php, node, load } = useRuntimes();
const name = props.app.app;
const info = useServerData<NodeInfo>(`apps/${name}/node`, (api) => api.get(`/apps/${segment(name)}/node`), { immediate: false });
const apps = useServerData<App[]>("apps", (api) => api.get("/apps"), { immediate: false });
const errors = useFormErrors(["domain", "repository", "branch", "env", "php", "node_version"]);

const form = reactive<EditForm>(editOf(props.app, null));
const tried = ref(false);
const can = computed(() => editable(props.app));
const body = computed(() => changes(props.app, info.data.value, form));
const wrong = computed(() => editProblems(props.app, form, apps.data.value ?? []));
const effects = computed(() => consequences(props.app, body.value));
const error = (field: keyof EditForm, sent: string = field): string | null => wrong.value[field] ?? errors.fields.value[sent] ?? null;

const phpOptions = computed(() => {
  const { current, legacy } = php.value;
  const kept = form.php && !current.includes(form.php) ? [{ value: form.php, label: `PHP ${form.php}${legacy.includes(form.php) ? ", out of support" : ""}` }] : [];
  const own = String(props.app.php ?? "");
  const was = own && own !== form.php && !current.includes(own) ? [{ value: own, label: `PHP ${own}, as now` }] : [];
  return [...current.map((version) => ({ value: version, label: `PHP ${version}` })), ...kept, ...was];
});
const nodeOptions = computed(() => {
  const majors = [...new Set([...node.value.majors, form.nodeVersion].filter(Boolean))];
  return [{ value: "", label: node.value.standard ? `Server default (${node.value.standard})` : "Server default" }, ...majors.map((major) => ({ value: major, label: `Node ${major}` }))];
});
const legacy = computed(() => can.value.php && php.value.legacy.includes(String(props.app.php ?? "")));

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    errors.clear();
    tried.value = false;
    Object.assign(form, editOf(props.app, info.data.value));
    void load();
    void apps.refresh();
    if (!isNode(props.app)) return;
    const before = editOf(props.app, info.data.value);
    await info.refresh();
    const after = editOf(props.app, info.data.value);
    for (const key of ["build", "start", "output", "health"] as const) if (form[key] === before[key]) form[key] = after[key];
  },
  { immediate: true },
);

async function submit(): Promise<void> {
  tried.value = true;
  if (Object.keys(wrong.value).length || Object.keys(body.value).length === 0) return;
  await run(`edit/${name}`, (api) => api.put(`/apps/${segment(name)}`, body.value), {
    label: `Change ${name}`,
    done: `${name} changed`,
    refresh: ["apps", `apps/${name}`, `apps/${name}/node`, `apps/${name}/webhook`, `apps/${name}/deploy-key`, `apps/${name}/aliases`],
    form: errors,
    accepted: () => emit("update:open", false),
  });
}
</script>

<template>
  <FormDialog
    :open="open"
    :title="`Settings of ${app.app}`"
    action="Save changes"
    width="lg"
    :busy="isBusy(`edit/${name}`)"
    :disabled="Object.keys(body).length === 0 || Object.keys(wrong).length > 0"
    :errors="errors"
    @update:open="emit('update:open', $event)"
    @submit="submit"
  >
    <Field v-slot="{ id }" label="Domain" :error="error('domain')">
      <Input :id="id" v-model="form.domain" class="font-mono text-[13px]" placeholder="shop.example.com" autofocus />
    </Field>
    <div>
      <Field v-slot="{ id }" label="Git repository" :error="error('repository')">
        <Input :id="id" v-model="form.repository" class="font-mono text-[13px]" placeholder="git@github.com:acme/shop.git" />
      </Field>
      <Check v-if="form.repository.trim() || form.isPublic" v-model="form.isPublic" class="mt-2.5" label="It is a public repository of somebody else" hint="Read over https without a deploy key. Pushes to it do not deploy." />
    </div>
    <div class="grid grid-cols-2 gap-4">
      <Field v-slot="{ id }" label="Branch" :error="error('branch')">
        <Input :id="id" v-model="form.branch" class="font-mono text-[13px]" placeholder="main" maxlength="64" />
      </Field>
      <Field v-slot="{ id }" label="Environment" :error="error('env')" :hint="`Deploys read cipi-${form.env.trim() || 'production'}.yml, then cipi.yml.`">
        <Input :id="id" v-model="form.env" class="font-mono text-[13px]" list="edit-environments" maxlength="32" />
        <datalist id="edit-environments"><option v-for="env in ENVIRONMENTS" :key="env" :value="env" /></datalist>
      </Field>
      <Field v-if="can.php" v-slot="{ id }" label="PHP" :error="error('php')">
        <Select :id="id" v-model="form.php" class="h-9 w-full" :options="phpOptions" />
      </Field>
      <Field v-if="can.nodePin || can.node" v-slot="{ id }" label="Node" :error="error('nodeVersion', 'node_version')" :hint="can.nodePin ? 'Builds the front end in deploys.' : undefined">
        <Select :id="id" v-model="form.nodeVersion" class="h-9 w-full" :options="nodeOptions" />
      </Field>
      <template v-if="can.node">
        <Field v-slot="{ id }" label="Served as">
          <Select :id="id" :model-value="form.mode" class="h-9 w-full" :options="NODE_MODES" @update:model-value="form.mode = $event" />
        </Field>
        <Field v-slot="{ id }" class="col-span-2" label="Build command">
          <Input :id="id" v-model="form.build" class="font-mono text-[13px]" placeholder="npm run build" />
        </Field>
        <template v-if="form.mode === 'ssr'">
          <Field v-slot="{ id }" label="Start command">
            <Input :id="id" v-model="form.start" class="font-mono text-[13px]" placeholder="npm run start" />
          </Field>
          <Field v-slot="{ id }" label="Health path" :error="error('health')">
            <Input :id="id" v-model="form.health" class="font-mono text-[13px]" placeholder="/" />
          </Field>
        </template>
        <Field v-else v-slot="{ id }" label="Output folder">
          <Input :id="id" v-model="form.output" class="font-mono text-[13px]" placeholder="dist" />
        </Field>
      </template>
    </div>
    <InfoBanner v-if="legacy" variant="warning">PHP {{ app.php }} is out of support. The app keeps running on it, but once moved to a newer version it cannot go back.</InfoBanner>
    <Field v-if="can.sharedDirs" v-slot="{ id }" label="Folders to keep between releases" optional :error="error('sharedDirs')" :hint="`One per line. ${sharedByType(appType(app)) ? `${sharedByType(appType(app))} always stays.` : 'A deploy replaces all the others.'}`">
      <TextArea :id="id" v-model="form.sharedDirs" :rows="2" mono placeholder="public/uploads" />
    </Field>
    <Check
      v-if="can.switchBy && form.mode === 'ssr'"
      :model-value="form.switchBy === 'recreate'"
      label="Stop the old release before starting the new one"
      hint="For an app that must never run twice at once. Visitors wait a moment at every deploy."
      @update:model-value="form.switchBy = $event ? 'recreate' : 'bluegreen'"
    />
    <InfoBanner v-if="effects.length"><p v-for="effect in effects" :key="effect">{{ effect }}</p></InfoBanner>
    <template #footer-start>{{ Object.keys(body).length === 0 ? "Nothing changed yet." : "" }}</template>
  </FormDialog>
</template>
