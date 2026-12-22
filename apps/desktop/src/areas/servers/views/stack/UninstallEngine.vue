<script setup lang="ts">
import { computed, ref, watch } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { count } from "../../lib/format";
import Check from "../../ui/Check.vue";
import Choices from "../../ui/Choices.vue";
import Field from "../../ui/Field.vue";
import FormDialog from "../../ui/FormDialog.vue";
import Remote from "../../ui/Remote.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";

/**
 * Replaces the server on port 3306 with the other one, or takes a database
 * server off the machine. The server says first what would happen: which
 * databases it has, and which apps still read it.
 */
const props = defineProps<{ engine: string }>();
const emit = defineEmits<{ close: [] }>();

interface Plan {
  label?: string;
  default?: boolean;
  answers?: boolean;
  databases?: string[];
  apps_local?: string[];
  apps_elsewhere?: string[];
  switch?: { to?: string; label?: string; possible?: boolean } | null;
  remove?: { needs_force?: boolean; default_after?: string | null };
}

const NAMES: Record<string, string> = { mariadb: "MariaDB", mysql: "MySQL", pgsql: "PostgreSQL" };
const plan = useServerData(`dbs/engines/${props.engine}/plan`, (api) => api.get<Plan>(`/dbs/engines/${props.engine}/uninstall`));
const { run, isBusy } = useActions();
const errors = useFormErrors();
const key = `engine/${props.engine === "mysql" ? "mariadb" : props.engine}`;

const label = computed(() => plan.data.value?.label ?? NAMES[props.engine] ?? props.engine);
const other = computed(() => {
  const s = plan.data.value?.switch;
  return s ? (s.label ?? NAMES[s.to ?? ""] ?? "MySQL") : null;
});
const databases = computed(() => plan.data.value?.databases ?? []);
const readers = computed(() => plan.data.value?.apps_local ?? []);
const answers = computed(() => plan.data.value?.answers !== false);
const needsForce = computed(() => plan.data.value?.remove?.needs_force === true || readers.value.length > 0);
const after = computed(() => {
  const next = plan.data.value?.remove?.default_after;
  if (!next) return "No database server is left on this machine.";
  return `${NAMES[next] ?? next} ${plan.data.value?.default ? "becomes" : "stays"} the default for new databases.`;
});

const action = ref<"switch" | "remove" | "">("");
const force = ref(false);
const noDump = ref(false);
const typed = ref("");
watch(
  () => plan.data.value,
  (p) => {
    if (p && !p.switch?.possible && !action.value) action.value = "remove";
  },
  { immediate: true },
);
const ready = computed(() => action.value === "switch" || (action.value === "remove" && typed.value.trim() === props.engine && (!needsForce.value || force.value) && (answers.value || noDump.value)));

function send(): void {
  const body = action.value === "remove" ? { action: "remove", force: needsForce.value, no_dump: noDump.value } : { action: "switch" };
  void run(key, (api) => api.post(`/dbs/engines/${props.engine}/uninstall`, body), {
    label: action.value === "switch" ? `Replace ${label.value} with ${other.value}` : `Remove ${label.value}`,
    show: true,
    form: errors,
    refresh: ["dbs/engines", "services", "status", "dbs"],
    accepted: () => emit("close"),
  });
}
</script>

<template>
  <FormDialog
    open
    width="lg"
    :title="other ? `Replace or remove ${label}` : `Remove ${label}`"
    :action="action === 'switch' ? `Replace with ${other}` : `Remove ${label}`"
    :danger="action !== 'switch'"
    :disabled="!ready"
    :busy="isBusy(key)"
    :errors="errors"
    @update:open="emit('close')"
    @submit="send"
  >
    <Remote :from="plan" what="What it would do" height="200px" bare>
      <div class="space-y-4">
        <InfoBanner v-if="!answers" variant="warning">{{ label }} does not answer, so its databases cannot be listed or saved. Start it from Services to keep a last copy, or remove it without one.</InfoBanner>
        <Choices
          v-if="other"
          v-model="action"
          label="What to do"
          :options="[
            {
              value: 'switch',
              label: `Replace it with ${other}`,
              hint: plan.data.value?.switch?.possible
                ? `${other} takes its place on the same port. There is nothing to convert.`
                : `Only with no databases and no apps on it, since nothing is converted. It has ${count(databases.length, 'database')} and ${count(readers.length, 'app')}.`,
              disabled: !plan.data.value?.switch?.possible,
            },
            { value: 'remove', label: 'Remove it from this server', hint: `For a server whose apps read their databases elsewhere. ${after}` },
          ]"
        />
        <template v-if="action === 'remove'">
          <p v-if="!other" class="text-[13px] text-muted-foreground">{{ after }}</p>
          <div class="text-[13px]">
            <p class="font-medium">{{ answers ? count(databases.length, "database") : "Databases not known" }}</p>
            <p v-if="databases.length" class="selectable mt-1 font-mono text-[12.5px] text-muted-foreground">{{ databases.join(", ") }}</p>
          </div>
          <InfoBanner v-if="readers.length" variant="destructive">
            {{ readers.join(", ") }} {{ readers.length === 1 ? "still reads" : "still read" }} this server and will stop working. Move {{ readers.length === 1 ? "its database" : "their databases" }} first, or remove it all the same.
          </InfoBanner>
          <Check v-if="needsForce" v-model="force" label="Remove it although apps still read it" />
          <Check v-model="noDump" label="Keep no last copy of the databases" hint="Otherwise each is saved in /var/backups/cipi-db-uninstall. The data folder is moved aside in both cases, not deleted." />
          <Field v-slot="{ id }" :label="`Type ${engine} to confirm`"><Input :id="id" v-model="typed" autocomplete="off" spellcheck="false" /></Field>
        </template>
      </div>
    </Remote>
  </FormDialog>
</template>
