<script setup lang="ts">
import { FileUp } from "lucide-vue-next";
import { computed, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { useToast } from "@/composables/useToast";
import { pickOpenFile } from "@/ipc/client";

import { dumpInfo, segment, toServerError, type ServerError } from "../../api";
import { size } from "../../lib/format";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import { useActions, useFormErrors, useServer, useServerData } from "../../useServer";
import { lastBackup } from "./backups";
import { dumpProblem, keyOf, pathProblem, type Database, type Limits } from "./dbs";
import { sendDump } from "./sending";

/** Puts a dump in the place of what a database holds: one of this computer,
 *  sent first, or one the server has. */
const props = defineProps<{ database: Database | null }>();
const emit = defineEmits<{ close: [] }>();
const { id } = useServer();
const { run, isBusy } = useActions();
const toast = useToast();
const errors = useFormErrors(["file"]);

/** Servers older than 5.9 take no uploads, and their API says so. */
const limits = useServerData<Limits | null>("dbs/uploads/limits", (api) => api.get<Limits>("/dbs/uploads/limits").catch(() => null), { immediate: false });
const from = ref<"here" | "server">("here");
const form = reactive({ path: "", name: "" });
const dump = ref<{ path: string; name: string; size: number } | null>(null);
const unreadable = ref<string | null>(null);
const name = computed(() => props.database?.name ?? "");
const last = computed(() => (props.database ? lastBackup(id, keyOf(props.database)) : null));
const uploads = computed(() => limits.data.value ?? null);
const where = computed(() => (uploads.value ? from.value : "server"));

watch(
  () => props.database,
  (database) => {
    if (!database) return;
    if (!limits.data.value) void limits.refresh();
    from.value = last.value ? "server" : "here";
    Object.assign(form, { path: last.value?.file ?? "/home/cipi/backups/", name: "" });
    dump.value = null;
    unreadable.value = null;
    errors.clear();
  },
  { immediate: true },
);
const dumpWrong = computed(() => unreadable.value ?? (dump.value && uploads.value ? dumpProblem(dump.value, uploads.value, size) : null));
const pathWrong = computed(() => pathProblem(form.path.trim()));
const ready = computed(() => form.name.trim() === name.value && (where.value === "here" ? !!dump.value && !dumpWrong.value : form.path.trim().endsWith(".sql.gz") && !pathWrong.value));
const busy = computed(() => !!props.database && isBusy(`dbs/${keyOf(props.database)}`));

async function choose(): Promise<void> {
  unreadable.value = null;
  try {
    const path = await pickOpenFile();
    if (path) dump.value = await dumpInfo(path);
  } catch (e) {
    dump.value = null;
    unreadable.value = toServerError(e).message;
  }
}

async function restore(): Promise<void> {
  const database = props.database;
  if (!database || !ready.value) return;
  const engine = database.engine || undefined;
  const key = `dbs/${keyOf(database)}`;
  const common = { label: `Restore ${database.name}`, done: `${database.name} is restored`, refresh: ["dbs", "disk/dbs"] };
  const call = `/dbs/${segment(database.name)}/restore`;
  if (where.value === "server") {
    await run(key, (api) => api.post(call, { file: form.path.trim(), engine }), { ...common, form: errors, show: true, accepted: () => emit("close") });
    return;
  }
  const file = dump.value;
  if (!file) return;
  emit("close");
  // Nothing to read when the person stopped it; the rest is said wherever they are now.
  const said = {
    ...useFormErrorsOnToast((error) => {
      if (error.code !== "cancelled") toast.error(`${database.name} was not restored`, error.message);
    }),
  };
  await run(key, async (api) => api.post(call, { upload_id: await sendDump(id, database.name, file), engine }), { ...common, form: said });
}
function useFormErrorsOnToast(set: (error: ServerError) => void): typeof errors {
  return { ...errors, set, clear: () => undefined };
}
</script>

<template>
  <FormDialog :open="!!database" :title="`Restore ${name}`" :action="where === 'here' ? 'Send and restore' : 'Restore'" width="lg" danger :busy="busy" :disabled="!ready" :errors="errors" @update:open="!$event && emit('close')" @submit="restore">
    <InfoBanner variant="warning">The dump takes the place of everything in {{ name }}. Back it up first if you may need what is there now.</InfoBanner>
    <SegmentedControl
      v-if="uploads"
      v-model="from"
      :options="[
        { value: 'here', label: 'A file of this computer' },
        { value: 'server', label: 'A dump on the server' },
      ]"
    />
    <div v-if="where === 'here'">
      <div class="flex min-h-[52px] items-center gap-3 border bg-background px-3.5 py-2 text-[13px]">
        <div class="min-w-0 flex-1">
          <template v-if="dump"><p class="truncate font-mono text-[12.5px]" :title="dump.path">{{ dump.name }}</p><p class="text-xs text-muted-foreground">{{ size(dump.size) }}</p></template>
          <p v-else class="text-muted-foreground">A .sql or .sql.gz up to {{ size(uploads?.max_size) }}</p>
        </div>
        <Button variant="outline" size="sm" @click="choose"><FileUp /> {{ dump ? "Another file" : "Choose a file" }}</Button>
      </div>
      <p v-if="dumpWrong" class="mt-1.5 text-xs text-destructive" role="alert">{{ dumpWrong }}</p>
      <p v-else class="mt-1.5 text-xs text-muted-foreground">It is sent in pieces, and deleted from the server when the restore ends. You can go on working meanwhile.</p>
    </div>
    <Field v-else v-slot="{ id: field }" label="Dump on the server" :error="pathWrong || errors.fields.value.file" :hint="last && form.path === last.file ? 'The last backup made from here.' : 'A .sql.gz made by Back up, or by sudo cipi db backup.'">
      <Input :id="field" v-model="form.path" class="font-mono text-[13px]" autocomplete="off" spellcheck="false" />
    </Field>
    <Field v-slot="{ id: field }" :label="`Type ${name} to confirm`"><Input :id="field" v-model="form.name" class="font-mono text-[13px]" :placeholder="name" autocomplete="off" autocapitalize="none" spellcheck="false" /></Field>
  </FormDialog>
</template>
