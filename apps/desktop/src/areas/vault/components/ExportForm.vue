<script setup lang="ts">
import { Download } from "lucide-vue-next";
import { computed, ref, useId, watch } from "vue";
import { useRoute } from "vue-router";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { pickSaveFile, type IpcError } from "@/ipc/client";

import { vaultExportBackup, vaultExportPlain, vaultStrength, type ExportSelection, type Strength } from "../api";
import { plural } from "../lists";
import { chooseForExport, chosenForExport, exportName } from "../transfer";
import { useVault } from "../useVault";
import EditorField from "./EditorField.vue";
import SecretInput from "./SecretInput.vue";
import StrengthMark from "./StrengthMark.vue";

/** Writes the vault, or part of it, to a file: a backup with a passphrase of
 *  its own, or plain text for another app. */
const route = useRoute();
const toast = useToast();
const { status, projects, items } = useVault();
const id = useId();
const MIN = 8;

type What = "all" | "projects" | "items";
const chosen = ref(chosenForExport());
const what = ref<What>(chosen.value.length ? "items" : route.query.project ? "projects" : "all");
const picked = ref<string[]>(typeof route.query.project === "string" ? [route.query.project] : []);
const loose = computed(() => items.value.filter((i) => i.project_id === null).length);
const inProject = (project: string): number => items.value.filter((i) => (i.project_id ?? "") === project).length;
const lines = computed(() => [
  ...projects.value.map((p) => ({ id: p.id, name: p.name, count: inProject(p.id) })),
  ...(loose.value ? [{ id: "", name: "No project", count: loose.value }] : []),
]);
const whats = computed(() => [
  { value: "all" as What, label: "The whole vault", count: items.value.length },
  ...(projects.value.length ? [{ value: "projects" as What, label: "Some projects", count: null }] : []),
  ...(chosen.value.length ? [{ value: "items" as What, label: "The items you selected", count: chosen.value.length }] : []),
]);
const selection = computed<ExportSelection>(() => {
  if (what.value === "projects") return { what: "projects", ids: picked.value.map((p) => p || null) };
  if (what.value === "items") return { what: "items", ids: chosen.value };
  return { what: "all" };
});
const count = computed(() => {
  if (what.value === "projects") return picked.value.reduce((n, project) => n + inProject(project), 0);
  return what.value === "items" ? chosen.value.length : items.value.length;
});

type Format = "backup" | "json" | "csv" | "spreadsheet";
const format = ref<Format>("backup");
const FORMATS: { value: Format; label: string; text: string }[] = [
  {
    value: "backup",
    label: "Cipi backup",
    text: "Encrypted, with everything: projects, items, saved queries, snippets and known hosts.",
  },
  { value: "json", label: "JSON", text: "Plain text with every field, for a script. Cipi can read it back." },
  { value: "csv", label: "CSV", text: "Plain text for another password manager. Servers and databases become an address with a username and a password." },
  { value: "spreadsheet", label: "CSV for a spreadsheet", text: "Like CSV, but nothing in it can run as a formula." },
];
const plain = computed(() => format.value !== "backup");
const locks = computed(() => status.value?.state === "open" && status.value.protection === "password");

const passphrase = ref("");
const again = ref("");
const sure = ref(false);
const password = ref("");
const wrong = ref(false);
const failure = ref("");
const busy = ref(false);
const strength = ref<Strength | null>(null);
let turn = 0;
watch(passphrase, async (typed) => {
  const mine = ++turn;
  const next = typed ? await vaultStrength(typed, []).catch(() => null) : null;
  if (mine === turn) strength.value = next;
});
watch([format, what], () => {
  sure.value = false;
  password.value = "";
  wrong.value = false;
  failure.value = "";
});

const long = computed(() => [...passphrase.value].length >= MIN);
const differs = computed(() => again.value.length > 0 && !passphrase.value.startsWith(again.value));
const ready = computed(() => {
  if (!count.value) return false;
  if (plain.value) return sure.value && (!locks.value || !!password.value);
  return long.value && passphrase.value === again.value;
});

async function save(): Promise<void> {
  if (!ready.value || busy.value) return;
  const extension = format.value === "backup" ? "cipi" : format.value === "json" ? "json" : "csv";
  const path = await pickSaveFile(exportName(plain.value ? "passwords" : "backup", extension));
  if (!path) return;
  busy.value = true;
  failure.value = "";
  wrong.value = false;
  try {
    const written =
      format.value === "backup"
        ? await vaultExportBackup(path, passphrase.value, selection.value)
        : await vaultExportPlain(path, format.value, selection.value, locks.value ? password.value : null);
    toast.success(`${plural(written, "item")} saved`, path, 6000);
    passphrase.value = again.value = password.value = "";
    sure.value = false;
    chooseForExport([]);
  } catch (e) {
    const { code, message } = e as IpcError;
    wrong.value = code === "wrong_password";
    failure.value = wrong.value ? "This is not the master password." : message;
  } finally {
    busy.value = false;
  }
}

const OPTION =
  "-mt-px flex cursor-pointer items-start gap-2.5 border px-3 py-2.5 first:mt-0 has-[:focus-visible]:outline has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ring";
const optionTone = (on: boolean): string => (on ? "relative border-brand/45 bg-selected" : "bg-card hover:bg-accent/60");
</script>

<template>
  <form class="grid items-start gap-x-10 gap-y-7 lg:grid-cols-2" data-testid="export-form" @submit.prevent="save">
    <div class="space-y-7">
      <fieldset>
        <legend class="mb-2 text-[13px] font-semibold">What to save</legend>
        <label v-for="option in whats" :key="option.value" :class="[OPTION, optionTone(what === option.value)]">
          <input v-model="what" type="radio" :name="`${id}-what`" :value="option.value" class="mt-0.5 accent-brand outline-none" />
          <span class="min-w-0 flex-1 text-[13.5px] font-medium leading-5">{{ option.label }}</span>
          <span v-if="option.count !== null" class="text-xs leading-5 text-muted-foreground">{{ plural(option.count, "item") }}</span>
        </label>
      </fieldset>
      <fieldset v-if="what === 'projects'" class="border bg-card">
        <legend class="sr-only">Projects</legend>
        <label
          v-for="line in lines"
          :key="line.id"
          class="flex h-9 cursor-pointer items-center gap-2.5 border-b px-3 text-[13.5px] last:border-b-0 hover:bg-accent/60"
        >
          <input v-model="picked" type="checkbox" :value="line.id" class="size-4 accent-brand" />
          <span class="min-w-0 flex-1 truncate" :class="!line.id && 'text-muted-foreground'">{{ line.name }}</span>
          <span class="font-mono text-[11px] tabular-nums text-faint">{{ line.count }}</span>
        </label>
      </fieldset>
      <fieldset>
        <legend class="mb-2 text-[13px] font-semibold">As</legend>
        <label v-for="option in FORMATS" :key="option.value" :class="[OPTION, optionTone(format === option.value)]">
          <input v-model="format" type="radio" :name="`${id}-format`" :value="option.value" class="mt-0.5 accent-brand outline-none" />
          <span class="min-w-0">
            <span class="block text-[13.5px] font-medium leading-5">{{ option.label }}</span>
            <span class="block text-xs leading-relaxed text-muted-foreground">{{ option.text }}</span>
          </span>
        </label>
      </fieldset>
    </div>

    <div class="space-y-4">
      <template v-if="!plain">
        <div>
          <h3 class="text-[13px] font-semibold">Passphrase of this backup</h3>
          <p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            Only this passphrase opens the file, on any computer. It has nothing to do with your master password: write it
            down where you will find it, because a backup without it is worth nothing.
          </p>
        </div>
        <EditorField label="Passphrase" :for="`${id}-pass`" :hint="passphrase && !long ? `At least ${MIN} characters.` : undefined">
          <template #aside><StrengthMark v-if="strength" :strength="strength" /></template>
          <SecretInput :id="`${id}-pass`" v-model="passphrase" label="passphrase" generate />
        </EditorField>
        <EditorField label="Type it again" :for="`${id}-again`" :error="differs ? 'This is not the same.' : undefined">
          <SecretInput :id="`${id}-again`" v-model="again" label="repeated passphrase" :invalid="differs" />
        </EditorField>
      </template>
      <template v-else>
        <label class="flex cursor-pointer items-start gap-2.5 border border-destructive/40 bg-destructive/10 px-3.5 py-3">
          <input v-model="sure" type="checkbox" class="mt-0.5 size-4 accent-destructive" data-testid="sure-plain" />
          <span>
            <span class="block text-[13.5px] font-semibold">Whoever opens this file can read every password in it</span>
            <span class="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
              So can any app on this computer, and any cloud folder it ends up in. I will delete it as soon as I have used it.
            </span>
          </span>
        </label>
        <EditorField v-if="locks" label="Master password" :for="`${id}-master`" :error="wrong ? failure : undefined">
          <SecretInput :id="`${id}-master`" v-model="password" label="master password" :invalid="wrong" />
        </EditorField>
      </template>
      <p v-if="failure && !wrong" role="alert" class="text-[13px] text-destructive">{{ failure }}</p>
      <Button type="submit" :variant="plain ? 'destructive' : 'default'" :disabled="!ready || busy">
        <Spinner v-if="busy" class="!size-3.5" /><Download v-else />
        {{ plain ? (count ? `Save ${plural(count, "item")} as plain text…` : "Save as plain text…") : "Save the backup…" }}
      </Button>
      <p v-if="!count" class="text-[13px] text-muted-foreground">
        {{ what === "projects" ? "Choose at least one project with something in it." : "There is nothing to save yet." }}
      </p>
    </div>
  </form>
</template>
