<script setup lang="ts">
import { RefreshCw, ShieldCheck } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { instanceKind, policiesOf, usesOf, type Aws } from "../../../lib/cloud";
import { ago } from "../../../lib/format";
import AppLink from "../../../ui/AppLink.vue";
import CopyText from "../../../ui/CopyText.vue";
import DataTable from "../../../ui/DataTable.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useServerData } from "../../../useServer";
import Policies from "./Policies.vue";

/** Amazon services for the apps of a server on EC2. The server uses the role of
 *  its instance: no key is typed here, and nothing here deletes. */
const props = defineProps<{ aws: Aws }>();
const { run, isBusy } = useActions();
const policies = useServerData("aws/policy", (api) => (props.aws.ec2 ? api.get<Record<string, unknown>>("/aws/policy") : Promise.resolve({})));
const docs = computed(() => policiesOf(policies.data.value ?? {}, props.aws));
const boundary = computed(() => docs.value[0]?.name ?? props.aws.boundary_policy ?? "cipi-app-boundary");
const role = computed(() => props.aws.suggested_role ?? "cipi-server");
/** An older Cipi knows mail and files only. */
const data = computed(() => props.aws.instances !== undefined);
const install = (again: boolean): void =>
  void run("aws/install", (api) => api.post("/aws/install"), {
    label: again ? "Set up AWS again" : "Set up AWS",
    confirm: { title: again ? "Set up AWS again?" : "Set up AWS on this server?", body: `The role of the instance is checked${again ? " again" : ""}, and a firewall rule lets only root use it.`, action: again ? "Set up again" : "Set up AWS", calm: true, icon: ShieldCheck },
    refresh: ["aws"],
  });
</script>

<template>
  <Section v-if="!aws.ec2" title="AWS for the apps of this server">
    <Status tone="idle">Not an EC2 instance</Status>
    <p class="mt-2 max-w-[76ch] text-[13px] leading-relaxed text-muted-foreground">Cipi sets up Amazon services for apps on a server that runs on EC2, with the role of the instance. An app on any other server can still use them with keys of its own, in its environment.</p>
  </Section>
  <template v-else>
    <Section v-if="!aws.installed" title="Set up AWS" description="An app then sends its mail through SES and keeps its files in a bucket of its own; with a newer Cipi, also its database on RDS, its cache on ElastiCache and its jobs on SQS. No key is typed here: the server uses the role of its instance.">
      <template #actions><Button size="sm" :disabled="isBusy('aws/install')" @click="install(false)"><ShieldCheck /> Set up AWS</Button></template>
      <p class="mb-3 text-[13px]">Once, in the AWS console of account <span class="font-mono text-[12.5px]">{{ aws.account ?? "?" }}</span> ({{ aws.region ?? "?" }}):</p>
      <ol class="list-decimal space-y-2 pl-5 text-[13px] leading-relaxed text-muted-foreground">
        <li>IAM, Policies, Create policy: the first document below, named <CopyText :value="boundary" label="name" /></li>
        <li>IAM, Policies, Create policy: the second document, named <CopyText :value="role" label="name" /></li>
        <li>IAM, Roles, Create role, AWS service, EC2: attach the policy {{ role }}, and give the role the same name.</li>
        <li>EC2, this instance, Actions, Security, Modify IAM role: choose {{ role }}.</li>
        <li>Only for Lambda, databases, caches or queues: create the other documents too, and attach them to the same role.</li>
        <li>Come back here and set it up.</li>
      </ol>
    </Section>
    <template v-else>
      <Section title="AWS account" description="The server uses the role of its instance, and gives each app a user of its own.">
        <template #actions><Button variant="outline" size="sm" :disabled="isBusy('aws/install')" @click="install(true)"><RefreshCw /> Set up again</Button></template>
        <InfoBanner v-if="aws.guard === false" class="mb-3" variant="destructive">The firewall rule that keeps the role for root is not working, so any user of the server could use it. Set AWS up again to put it back.</InfoBanner>
        <Details>
          <DetailRow label="Account" :value="`${aws.account ?? '-'}, ${aws.region ?? '-'}`" mono />
          <DetailRow label="Role of the instance" :value="aws.role" mono />
          <DetailRow label="Who can use it"><Status :tone="aws.guard ? 'ok' : 'bad'">{{ aws.guard ? "Only root" : "Anyone on the server" }}</Status></DetailRow>
          <DetailRow label="Set up" :value="ago(aws.installed_at)" />
        </Details>
      </Section>
      <Section title="Apps" description="What each one has on AWS. Turn a service on or off on the page of the app." flush>
        <DataTable
          label="Apps on AWS"
          :rows="aws.apps ?? []"
          :row-key="(a) => a.app"
          empty="No app uses AWS yet."
          :columns="[
            { key: 'app', label: 'App' },
            { key: 'uses', label: 'Uses' },
          ]"
        >
          <template #app="{ row }"><AppLink :app="row.app" section="aws" /></template>
          <template #uses="{ row }">
            <span v-for="u in usesOf(row)" :key="u.what" class="flex gap-3 py-0.5"><span class="w-20 shrink-0 text-muted-foreground">{{ u.what }}</span><span class="break-all font-mono text-[12.5px]" :class="u.off ? 'text-faint' : ''">{{ u.where }}</span><span v-if="u.off" class="text-xs text-muted-foreground">kept, but off</span></span>
            <span v-if="!usesOf(row).length" class="text-faint">Nothing</span>
          </template>
        </DataTable>
      </Section>
      <Section v-if="data" title="Databases and caches on AWS" description="One of each is shared by the apps, unless an app has its own. AWS bills each one by the hour for as long as it exists." flush>
        <DataTable
          label="Databases and caches on AWS"
          :rows="aws.instances ?? []"
          :row-key="(i) => i.id"
          empty="None yet: the first app that moves its database or its cache makes the shared one."
          :columns="[
            { key: 'id', label: 'Instance' },
            { key: 'kind', label: 'Kind' },
            { key: 'apps', label: 'Used by' },
            { key: 'status', label: 'State' },
          ]"
        >
          <template #id="{ row }"><span class="font-mono text-[12.5px]">{{ row.id }}</span><span class="block text-xs text-muted-foreground">{{ row.shared === false ? `only for ${row.app || "one app"}` : "shared" }}</span></template>
          <template #kind="{ row }"><span class="text-muted-foreground">{{ instanceKind(row) }}</span></template>
          <template #apps="{ row }"><span v-if="row.apps?.length">{{ row.apps.join(", ") }}</span><span v-else class="text-warning">No app, still billed</span></template>
          <template #status="{ row }"><Status :tone="row.status === 'available' ? 'ok' : 'warn'" class="capitalize">{{ row.status || "-" }}</Status></template>
        </DataTable>
        <template v-if="aws.network" #note>In private subnets ({{ (aws.network.cidrs ?? []).join(", ") }}) of {{ aws.network.vpc }}: only this server reaches them, and its Lambda functions, through {{ aws.network.sg }}.</template>
      </Section>
    </template>
    <Policies v-if="docs.length" :docs="docs" />
    <Section title="Deleting" description="Turning a service off keeps what is on AWS. Deleting it for good is done on the server, where it asks twice.">
      <div class="flex flex-col items-start gap-2 text-[13px]">
        <CopyText value="sudo cipi aws mail|storage|database|cache|queues APP destroy --confirm=APP" label="command" />
        <CopyText value="sudo cipi aws instances destroy ID --confirm=ID" label="command" />
        <CopyText value="sudo cipi aws uninstall" label="command" />
      </div>
    </Section>
  </template>
</template>
