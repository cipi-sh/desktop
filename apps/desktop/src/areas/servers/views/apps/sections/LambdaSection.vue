<script setup lang="ts">
import { FileCode, KeyRound, Power, Rocket, Zap } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { toastOnError } from "@/lib/toastActions";

import { saveText, toServerError, type ServerApi } from "../../../api";
import { ago, count } from "../../../lib/format";
import type { Question } from "../../../ui/confirm";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import PageTabs from "../../../ui/PageTabs.vue";
import Remote from "../../../ui/Remote.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import Section from "../../../ui/Section.vue";
import { useActions, useServer, useServerData } from "../../../useServer";
import { useTab } from "../../../useTab";
import SectionLink from "../SectionLink.vue";
import { useApp } from "../useApp";
import FrontDoor from "./lambda/FrontDoor.vue";
import FunctionLogs from "./lambda/FunctionLogs.vue";
import { bodyOf, formOf, problemsOf, type Lambda } from "./lambda/read";
import SettingsForm from "./lambda/SettingsForm.vue";
import Checks, { type CheckLine } from "./parts/Checks.vue";
import ServerLink from "./parts/ServerLink.vue";
import SetUp from "./parts/SetUp.vue";

/** The app on AWS Lambda: a few heavy addresses, or all of it with this server ready to take it back. */
const { name, path, data } = useApp();
const { api } = useServer();
const { run, isBusy } = useActions();
const toast = useToast();

const from = useServerData<Lambda | { missing: string }>(data("serverless"), async (server) => {
  try {
    return await server.get<Lambda>(path("serverless"), { timeout: 60 });
  } catch (e) {
    const error = toServerError(e);
    if (error.code === "conflict") return { missing: error.message };
    throw error;
  }
});
const live = computed<Lambda>(() => (from.data.value && !("missing" in from.data.value) ? from.data.value : {}));

const TABS = ["overview", "settings", "logs"] as const;
const tab = useTab([...TABS]);
const tabs = [
  { value: "overview" as const, label: "Overview" },
  { value: "settings" as const, label: "Settings" },
  { value: "logs" as const, label: "Logs" },
];

const form = ref(formOf({}));
const tried = ref(false);
watch(live, (now) => ((form.value = formOf(now)), (tried.value = false)), { immediate: true });
const changed = computed(() => JSON.stringify(form.value) !== JSON.stringify(formOf(live.value)));

const key = data("serverless/change");
const busy = computed(() => isBusy(key));
const change = (action: string | null, body: Record<string, unknown>, label: string, done: string, extra: { confirm?: Question; show?: boolean } = {}): Promise<boolean> =>
  run(key, (server) => server.post(path("serverless", ...(action ? action.split("/") : [])), body), { label, done, refresh: [data("serverless"), "serverless"], ...extra });

async function save(label: string, done: string): Promise<void> {
  tried.value = true;
  if (Object.keys(problemsOf(form.value)).length) return;
  await change(null, bodyOf(form.value), label, done);
}
const deploy = (force = false): Promise<boolean> => change("deploy", force ? { force: true } : {}, `Deploy ${name} on Lambda`, `${name} is on Lambda`);
const move = (): Promise<boolean> =>
  change("cutover", {}, `Move ${name} to Lambda`, "Change the DNS records in its output", {
    show: true,
    confirm: { title: `Move ${name} to Lambda?`, body: "The certificate, CloudFront and its address are checked first. The output then says which DNS records to change where your domain's DNS is. Nothing moves before that.", action: "Check and show the records", calm: true },
  });
const back = (): Promise<boolean> =>
  change("failback", {}, `Bring ${name} back to this server`, "Put back the DNS records in its output", {
    show: true,
    confirm: { title: `Bring ${name} back to this server?`, body: "The output says which DNS records to put back. This server answers with its own certificate, as it always did.", action: "Show the records", calm: true },
  });
const turnOff = (): Promise<boolean> =>
  run(key, (server) => server.delete(path("serverless")), {
    label: `Turn Lambda off for ${name}`,
    done: "Lambda is off",
    refresh: [data("serverless"), "serverless"],
    confirm: {
      title: `Turn Lambda off for ${name}?`,
      body: `Everything it answers comes back to this server first. Then its functions, its role and its parameters${live.value.mode === "primary" ? ", its CloudFront distribution and its certificate" : ""} are deleted at AWS.`,
      action: "Turn Lambda off",
      icon: Power,
    },
  });
const saveYaml = (): Promise<unknown> =>
  toastOnError("Could not save the file", async () => {
    const file = await api.get<{ filename?: string; yaml?: string }>(path("serverless", "eject"), { timeout: 60 });
    if (await saveText(file.filename ?? "serverless.yml", file.yaml ?? "")) toast.success("Saved", "The same function for plain Bref and the Serverless Framework. Nothing changed at AWS.");
  });

const more = computed(() => [
  { label: "Send its .env again", icon: KeyRound, run: () => change("env/sync", {}, `Send the .env of ${name} to Lambda`, "Lambda has the .env as it is now") },
  { label: "Deploy even if it is there", icon: Rocket, run: () => deploy(true) },
  { label: "Save a serverless.yml", icon: FileCode, run: saveYaml },
  { label: "Turn Lambda off…", icon: Power, danger: true, blocked: live.value.primary?.live ? "Visitors go to Lambda now. Go back to this server first, and wait for the DNS." : undefined, run: turnOff },
]);
const doctor = (server: ServerApi): Promise<{ checks?: CheckLine[] }> => server.get(path("serverless", "doctor"), { query: form.value.mode === "primary" ? { mode: "primary" } : {}, timeout: 90 });
</script>

<template>
  <Remote v-slot="{ data: read }" :from="from" what="Lambda" height="420px">
    <EmptyState v-if="'missing' in read" :icon="Zap" title="This server does not use Lambda yet" :description="read.missing"><ServerLink class="text-[13px]" to="cloud?tab=lambda">Set it up on the server's Cloud page</ServerLink></EmptyState>
    <template v-else-if="!read.enabled">
      <SetUp :icon="Zap" title="Run heavy work on AWS Lambda" :points="['Every deploy goes to Lambda too, after a check of the function', 'The app needs bref/bref and bref/laravel-bridge in its composer.json', 'The first app sets up a private network, a proxy and a bucket at AWS, which AWS bills']">
        A request that takes seconds or a lot of memory no longer slows down the others: Lambda runs it beside this server, with the same release and the same .env.
        <template #form><SettingsForm v-model="form" :tried="tried" /></template>
        <template #action><Button variant="outline" :disabled="busy" @click="save(`Turn Lambda on for ${name}`, 'Lambda is on')"><Spinner v-if="busy" class="size-4" />Turn Lambda on</Button></template>
      </SetUp>
      <Checks title="Is the app ready for it" description="Bref in the release, the PHP version, sessions, cache and database that work from Lambda, and its size." :read="doctor" />
    </template>

    <template v-else>
      <PageTabs v-model="tab" class="!px-0" :tabs="tabs" label="Parts of Lambda" />
      <template v-if="tab === 'overview'">
        <InfoBanner v-if="read.in_sync === false" variant="warning">Lambda runs release {{ read.release ?? "unknown" }} and this server {{ read.release_on_ec2 ?? "another" }}: the last deploy did not reach Lambda. Deploy there again. If it fails, <button type="button" class="font-medium underline underline-offset-4" @click="tab = 'logs'">the logs</button> say why.</InfoBanner>
        <Section :title="read.mode !== 'primary' ? 'A part of the app runs on Lambda' : read.primary?.live ? 'The whole app runs on Lambda' : 'The whole app is ready on Lambda'">
          <template #actions>
            <Button variant="outline" size="sm" :disabled="busy" @click="deploy()"><Spinner v-if="busy" class="size-4" /><Rocket v-else /> Deploy on Lambda</Button>
            <RowMenu name="Lambda" :busy="busy" :actions="more" />
          </template>
          <Details>
            <DetailRow v-if="read.mode !== 'primary'" label="Answers">
              <span class="flex flex-wrap gap-1.5"><span v-for="route in read.routes ?? []" :key="route" class="border bg-muted px-1.5 py-0.5 font-mono text-[12px]">{{ route }}</span></span>
              <template #action><Button variant="ghost" size="sm" class="-mr-3" @click="tab = 'settings'">Change</Button></template>
            </DetailRow>
            <DetailRow label="Live"><span>release {{ read.release ?? "-" }}, version {{ read.alias_version ?? read.version ?? "-" }}</span><span v-if="read.deployed_at" class="text-muted-foreground">, {{ ago(read.deployed_at) }}</span></DetailRow>
            <DetailRow label="Function"><CopyText v-if="read.functions?.web" :value="read.functions.web" label="the name" /></DetailRow>
            <DetailRow label="Runs with">{{ read.memory }} MB, up to {{ read.timeout }} s, {{ count(read.concurrency ?? 0, "request") }} at a time<template v-if="read.concurrency_reserved === false"> (not reserved, as the quota of the AWS account is too low)</template></DetailRow>
            <DetailRow label="PHP" :value="[read.php, read.arch].filter(Boolean).join(' on ')" />
            <DetailRow label="Its .env">{{ count(read.env?.ssm ?? 0, "secret") }} kept apart, {{ count(read.env?.inline ?? 0, "plain setting") }}<span v-if="read.env?.synced_at" class="text-muted-foreground">, sent {{ ago(read.env.synced_at) }}</span></DetailRow>
          </Details>
        </Section>
        <FrontDoor v-if="read.mode === 'primary'" :primary="read.primary ?? {}" :busy="busy" @make="save('Make the CloudFront distribution', 'CloudFront is there. Try the app on it.')" @move="move" @back="back" />
        <Checks title="What the app still needs" description="Bref in the release, what works from Lambda and what does not, its size, and what is live there." :read="doctor" />
      </template>
      <FunctionLogs v-else-if="tab === 'logs'" :live="read" />
      <Section v-else title="What runs on Lambda, and with what" description="Saved settings are deployed on Lambda at once.">
        <SettingsForm v-model="form" :tried="tried" />
        <div class="mt-5 flex items-center gap-2">
          <Button variant="outline" :disabled="!changed || busy" @click="save('Save the settings of Lambda', 'Saved, and live on Lambda')"><Spinner v-if="busy" class="size-4" />Save and deploy</Button>
          <Button v-if="changed" variant="ghost" @click="((form = formOf(live)), (tried = false))">Discard</Button>
        </div>
        <template #note>An app whose <SectionLink section="yml">cipi.yml</SectionLink> has a serverless part gets those settings back at its next deploy, so change them there.</template>
      </Section>
    </template>
  </Remote>
</template>
