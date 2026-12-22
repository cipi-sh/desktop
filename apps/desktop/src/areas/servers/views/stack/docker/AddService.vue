<script setup lang="ts">
import { FileUp, KeyRound, ScanSearch } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { answerOf, segment } from "../../../api";
import { COMPOSE_EXAMPLE, parseEnv, registryOf, RULES, type Box, type Preset } from "../../../lib/docker";
import Choices from "../../../ui/Choices.vue";
import CopyText from "../../../ui/CopyText.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Remote from "../../../ui/Remote.vue";
import TextArea from "../../../ui/TextArea.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";

/** Adds a service from a preset, an image, a compose file or a repository. A
 *  compose file is read by the server first, which says what it would run. */
const props = defineProps<{ registries: readonly string[]; taken: readonly string[] }>();
const emit = defineEmits<{ close: [] }>();

type Kind = "preset" | "image" | "compose" | "git";
interface Plan {
  ok: boolean;
  containers?: (Box & { ports?: { container: number; protocol?: string }[] })[];
  errors?: string[];
}

const presets = useServerData("docker/presets", (api) => api.get<Preset[]>("/docker/presets"));
const { run, isBusy } = useActions();
const errors = useFormErrors(["name", "image", "port", "volume", "command", "git", "branch", "path", "memory", "cpus", "app", "tag", "env"]);

const kind = ref<Kind>("preset");
const preset = ref("");
const v = ref({ name: "", app: "", tag: "", image: "", ports: "", volume: "", command: "", git: "", branch: "", path: "", memory: "", cpus: "" });
const compose = ref("");
const envText = ref("");
const isProject = computed(() => kind.value === "compose" || kind.value === "git");
const chosen = computed(() => presets.data.value?.find((p) => p.name === preset.value));
watch(
  () => presets.data.value,
  (list) => {
    if (list?.[0] && !preset.value) preset.value = list[0].name;
  },
  { immediate: true },
);
/** A name filled in by a preset follows it; a typed one stays. */
let suggested = "";
watch([preset, kind], () => {
  const fresh = kind.value === "preset" ? preset.value : "";
  if (v.value.name === suggested || !v.value.name) {
    v.value.name = fresh;
    suggested = fresh;
  }
});

const parsed = computed(() => parseEnv(envText.value));
const host = computed(() => registryOf(v.value.image.trim()));
const problem = (field: keyof typeof RULES, value: string): string | undefined => (value.trim() && !RULES[field].test(value.trim()) ? RULES[field].say : undefined);
const nameProblem = computed(() => (props.taken.includes(v.value.name) ? "Another service has this name" : problem("name", v.value.name)));

/** What was checked is what is added: a change asks for a check again. */
const plan = ref<{ of: string; plan: Plan } | null>(null);
const fingerprint = computed(() => JSON.stringify([v.value.name, compose.value, parsed.value.env]));
const current = computed(() => (plan.value?.of === fingerprint.value ? plan.value.plan : null));
const variables = computed(() => (Object.keys(parsed.value.env).length ? { env: parsed.value.env } : {}));
const stage = (): void => {
  const of = fingerprint.value;
  void run("docker/stage", (api) => api.put(`/docker/staged/${segment(v.value.name)}`, { compose: compose.value, ...variables.value }), {
    label: "Check the compose file",
    form: errors,
    accepted: (reply) => (plan.value = { of, plan: answerOf<Plan>(reply) }),
  });
};
async function load(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file && file.size <= 256 * 1024) compose.value = await file.text();
  input.value = "";
}
const picker = ref<HTMLInputElement | null>(null);

const deployKey = ref("");
const readKey = (): void => void run("docker/key", (api) => api.post(`/docker/keys/${segment(v.value.name)}`), { label: "Make the deploy key", form: errors, accepted: (reply) => (deployKey.value = answerOf<{ public_key?: string }>(reply).public_key ?? "") });

const ready = computed(() => {
  const x = v.value;
  if (!x.name || nameProblem.value || parsed.value.problem || problem("memory", x.memory) || problem("cpus", x.cpus)) return false;
  if (kind.value === "preset") return !!chosen.value;
  if (kind.value === "image") return RULES.image.test(x.image.trim()) && RULES.ports.test(x.ports.trim()) && !problem("volume", x.volume);
  if (kind.value === "git") return RULES.git.test(x.git.trim()) && !problem("branch", x.branch) && !problem("path", x.path);
  return current.value?.ok === true;
});
const given = (values: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(values).flatMap(([k, value]) => (value.trim() ? [[k, value.trim()]] : [])));
function add(): void {
  const x = v.value;
  const source =
    kind.value === "preset"
      ? { preset: preset.value, ...given({ tag: x.tag }) }
      : kind.value === "image"
        ? given({ image: x.image, port: x.ports, volume: x.volume, command: x.command })
        : kind.value === "git"
          ? given({ git: x.git, branch: x.branch, path: x.path })
          : { staged: true };
  void run("docker/add", (api) => api.post("/docker/services", { name: x.name, ...source, ...given({ app: x.app, memory: x.memory, cpus: x.cpus }), ...variables.value }), {
    label: `Add ${x.name}`,
    form: errors,
    refresh: ["docker"],
    accepted: () => emit("close"),
  });
}
</script>

<template>
  <FormDialog open width="xl" title="Add a service" action="Add service" :busy="isBusy('docker/add')" :disabled="!ready" :errors="errors" @update:open="emit('close')" @submit="add">
    <SegmentedControl
      v-model="kind"
      variant="plain"
      size="md"
      aria-label="What it runs"
      :options="[
        { value: 'preset', label: 'Preset' },
        { value: 'image', label: 'Image' },
        { value: 'compose', label: 'Compose file' },
        { value: 'git', label: 'Repository' },
      ]"
    />
    <Remote v-if="kind === 'preset'" v-slot="{ data }" :from="presets" what="Presets" height="180px">
      <Choices v-model="preset" label="Preset" :options="data.map((p) => ({ value: p.name, label: p.name, hint: `${p.description ?? ''} (${p.image})` }))" />
    </Remote>
    <div class="grid gap-4 sm:grid-cols-2">
      <Field v-slot="{ id, invalid }" label="Name" :error="errors.fields.value.name ?? nameProblem"><Input :id="id" v-model="v.name" class="font-mono" placeholder="analytics" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="For the app" optional :hint="kind === 'preset' ? 'Its .env lines are written for this app.' : 'Shown beside it.'" :error="errors.fields.value.app"><Input :id="id" v-model="v.app" class="font-mono" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      <template v-if="kind === 'image'">
        <Field
          v-slot="{ id, invalid }"
          class="sm:col-span-2"
          label="Image"
          :hint="host ? (registries.includes(host) ? `Docker is signed in to ${host}.` : `For a private image, sign Docker in to ${host} first.`) : undefined"
          :error="errors.fields.value.image ?? problem('image', v.image)"
          ><Input :id="id" v-model="v.image" class="font-mono" placeholder="ghcr.io/acme/worker:1.4" autocomplete="off" spellcheck="false" :aria-invalid="invalid"
        /></Field>
        <Field v-slot="{ id, invalid }" label="Ports of the container" hint="Each gets a port of this server, open to this server only." :error="errors.fields.value.port ?? problem('ports', v.ports)"><Input :id="id" v-model="v.ports" class="font-mono" placeholder="8080" autocomplete="off" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" label="Folder to keep" optional hint="Of the container: its content survives an update." :error="errors.fields.value.volume ?? problem('volume', v.volume)"><Input :id="id" v-model="v.volume" class="font-mono" placeholder="/data" autocomplete="off" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" class="sm:col-span-2" label="Command" optional :error="errors.fields.value.command"><Input :id="id" v-model="v.command" class="font-mono" placeholder="worker --queue=pdf" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      </template>
      <template v-if="kind === 'git'">
        <Field v-slot="{ id, invalid }" class="sm:col-span-2" label="Repository" hint="https:// for a public one, git@ for a private one." :error="errors.fields.value.git ?? problem('git', v.git)"><Input :id="id" v-model="v.git" class="font-mono" placeholder="git@github.com:acme/stack.git" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" label="Branch" optional :error="errors.fields.value.branch ?? problem('branch', v.branch)"><Input :id="id" v-model="v.branch" class="font-mono" placeholder="main" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" label="Compose file" optional hint="Its path. Otherwise compose.yml at the top." :error="errors.fields.value.path ?? problem('path', v.path)"><Input :id="id" v-model="v.path" class="font-mono" placeholder="deploy/compose.yml" autocomplete="off" spellcheck="false" :aria-invalid="invalid" /></Field>
      </template>
    </div>
    <div v-if="kind === 'git' && v.git.trim() && !v.git.trim().startsWith('https://')" class="text-[13px]">
      <template v-if="deployKey">
        <CopyText :value="deployKey" label="deploy key" block />
        <p class="mt-1.5 text-xs text-muted-foreground">Add it to the deploy keys of the repository, with read access, then add the service.</p>
      </template>
      <Button v-else variant="outline" size="sm" :disabled="!v.name || !!nameProblem || isBusy('docker/key')" @click="readKey"><KeyRound /> Get its deploy key</Button>
    </div>
    <template v-if="kind === 'compose'">
      <Field v-slot="{ id }" label="Compose file" hint="Its ports are open to this server only, its ./folders are its own, and its variables take the values below.">
        <TextArea :id="id" v-model="compose" :rows="12" mono :placeholder="COMPOSE_EXAMPLE" />
      </Field>
      <div class="flex gap-2">
        <input ref="picker" type="file" accept=".yml,.yaml" class="hidden" @change="load" />
        <Button variant="outline" size="sm" @click="picker?.click()"><FileUp /> Load a file</Button>
        <Button variant="outline" size="sm" :disabled="!v.name || !!nameProblem || !compose.trim() || !!parsed.problem || isBusy('docker/stage')" @click="stage"><Spinner v-if="isBusy('docker/stage')" class="size-4" /><ScanSearch v-else /> Check it</Button>
      </div>
      <InfoBanner v-if="current && !current.ok" variant="destructive">
        The server does not take it:
        <ul class="mt-1 list-disc pl-4"><li v-for="line in current.errors ?? []" :key="line">{{ line }}</li></ul>
      </InfoBanner>
      <InfoBanner v-else-if="current">
        It will run
        <ul class="mt-1 list-disc pl-4">
          <li v-for="c in current.containers ?? []" :key="c.service"><span class="font-mono">{{ c.service }}</span>, {{ c.build ? "built here" : c.image }}{{ c.ports?.length ? `, port ${c.ports.map((p) => p.container).join(", ")}` : "" }}</li>
        </ul>
      </InfoBanner>
      <p v-else class="text-xs text-muted-foreground">Check it first: the server says what it would run, and refuses what a project may not do, such as privileged containers or the host's network.</p>
    </template>
    <div class="grid gap-4" :class="kind === 'preset' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'">
      <Field v-slot="{ id, invalid }" label="Memory" optional :hint="isProject ? 'Of each container that sets none.' : undefined" :error="errors.fields.value.memory ?? problem('memory', v.memory)"><Input :id="id" v-model="v.memory" class="font-mono" placeholder="512m" :aria-invalid="invalid" /></Field>
      <Field v-slot="{ id, invalid }" label="CPUs" optional :hint="isProject ? 'Of each container that sets none.' : undefined" :error="errors.fields.value.cpus ?? problem('cpus', v.cpus)"><Input :id="id" v-model="v.cpus" class="font-mono" placeholder="1" :aria-invalid="invalid" /></Field>
      <Field v-if="kind === 'preset'" v-slot="{ id, invalid }" label="Tag" optional :error="errors.fields.value.tag"><Input :id="id" v-model="v.tag" class="font-mono" :placeholder="chosen?.image.split(':')[1] ?? 'latest'" :aria-invalid="invalid" /></Field>
    </div>
    <Field v-slot="{ id }" :label="isProject ? 'Values of its variables' : 'Variables'" optional hint="NAME=value, one on each line. Kept on the server, where only root reads them." :error="errors.fields.value.env ?? parsed.problem">
      <TextArea :id="id" v-model="envText" :rows="3" mono :placeholder="isProject ? 'DB_PASSWORD=…' : 'TZ=Europe/Rome'" />
    </Field>
  </FormDialog>
</template>
