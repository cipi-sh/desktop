<script setup lang="ts">
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";

import { ago } from "../../../../lib/format";
import Check from "../../../../ui/Check.vue";
import Choices from "../../../../ui/Choices.vue";
import DetailRow from "../../../../ui/DetailRow.vue";
import Details from "../../../../ui/Details.vue";
import Field from "../../../../ui/Field.vue";
import Kept from "./Kept.vue";
import { databaseBody, databaseForm, databaseProblems, engineLabel, type AppAws } from "./read";
import { useAws } from "./useAws";

const props = defineProps<{ aws: AppAws }>();
const { name, busy, set, unset } = useAws();
const db = computed(() => props.aws.database ?? null);
const laravel = computed(() => props.aws.target === "laravel");

const form = ref(databaseForm());
const tried = ref(false);
const problems = computed(() => databaseProblems(form.value, !!db.value));
const DATA = computed(() => [
  { value: "copy" as const, label: "Copy the database from the server", hint: laravel.value ? "The app is in maintenance mode while it copies." : "There is no maintenance mode for this app: do it when the site is quiet." },
  ...(db.value ? [{ value: "replace" as const, label: "Copy it over what RDS holds", hint: "What the app wrote there the last time is lost." }] : []),
  { value: "none" as const, label: db.value ? "Use what RDS holds from the last time" : "Start with an empty database" },
]);
async function turnOn(): Promise<void> {
  tried.value = true;
  if (Object.keys(problems.value).length) return;
  const accepted = await set("database", databaseBody(form.value, !!db.value, props.aws.target), `Move the database of ${name} to RDS`, "Its database is on RDS", {
    title: `Move the database of ${name} to RDS?`,
    body: `${db.value ? "" : "An instance may be made first. That takes 5 to 15 minutes, and AWS bills it by the hour for as long as it exists. "}The database on the server stays as it is.`,
    action: "Move it",
    calm: form.value.copy !== "replace",
  });
  if (accepted) form.value = { ...databaseForm(), class: form.value.class };
}
const turnOff = (): Promise<boolean> =>
  unset(
    "database",
    `Put ${name} back on the server's database`,
    `${name} uses the server's database again`,
    { title: `Put ${name} back on the server's database?`, body: "It is as it was when it moved. What the app wrote on RDS since then stays there and is not copied back.", action: "Go back to the server" },
    { yes: true },
  );
</script>

<template>
  <InfoBanner v-if="db?.pending && !db.attached" variant="warning">The instance was still being made when the job ended, and the app still uses the server's database. Turn it on again once the instance is ready, and the move finishes.</InfoBanner>
  <Details v-if="db" class="max-w-[720px]">
    <DetailRow label="Instance"><span class="font-mono text-[12.5px]">{{ db.instance }}</span> <span class="text-muted-foreground">{{ db.shared === false ? "the app's own" : "shared by the server's apps" }}</span></DetailRow>
    <DetailRow label="Runs" :value="[engineLabel(db.engine, db.version), db.class, db.status].filter(Boolean).join(', ')" />
    <DetailRow v-if="db.endpoint" label="Address" :value="`${db.endpoint}${db.port ? `:${db.port}` : ''}`" copy />
    <DetailRow label="Database and user"><span class="font-mono text-[12.5px]">{{ db.name }}</span> as <span class="font-mono text-[12.5px]">{{ db.user }}</span></DetailRow>
    <DetailRow v-if="db.attached && db.since" label="In use" :value="`${ago(db.since)}${db.copied === false ? ', started without a copy' : ''}`" />
  </Details>
  <p v-else class="max-w-[640px] text-[13px] leading-relaxed text-muted-foreground">The same engine and version as the server, so moving is a copy. The app gets a database, a user and a password of its own, and reads them over TLS.</p>
  <Button v-if="db?.attached" variant="outline" size="sm" :disabled="busy()" @click="turnOff">Go back to the server's database</Button>
  <form v-else class="max-w-[560px] space-y-4" @submit.prevent="turnOn">
    <template v-if="!db">
      <Check v-model="form.dedicated" label="An instance of its own" hint="Otherwise it uses the one the server's apps share, which is made if it is not there." />
      <div class="grid items-start gap-4 md:grid-cols-2">
        <Field v-slot="{ id, invalid }" label="Class" hint="For an instance made now." :error="tried ? problems.class : null"><Input :id="id" v-model="form.class" class="font-mono" spellcheck="false" :aria-invalid="invalid" /></Field>
        <Field v-slot="{ id, invalid }" label="Storage in GB" hint="It grows by itself, up to five times." :error="tried ? problems.storage : null"><Input :id="id" v-model="form.storage" inputmode="numeric" :aria-invalid="invalid" /></Field>
      </div>
    </template>
    <Choices v-model="form.copy" label="The data" :options="DATA" />
    <Check v-if="!laravel && form.copy !== 'none'" v-model="form.force" label="Copy while the site is open" hint="What is written during the copy stays behind. The server asks for this, as the site cannot be closed." />
    <Button type="submit" variant="outline" size="sm" :disabled="busy()">{{ db ? "Turn it on again" : "Move it to RDS" }}</Button>
  </form>
  <Kept v-if="db && !db.attached" service="database">The database on RDS is still there. A last dump is kept on the server when it is deleted.</Kept>
</template>
