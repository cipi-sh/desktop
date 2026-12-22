<script setup lang="ts">
import { RefreshCw, Zap } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { portName, type Aws, type Serverless } from "../../../lib/cloud";
import { ago } from "../../../lib/format";
import AppLink from "../../../ui/AppLink.vue";
import Choices from "../../../ui/Choices.vue";
import CopyText from "../../../ui/CopyText.vue";
import DataTable from "../../../ui/DataTable.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";

const props = defineProps<{ aws: Aws }>();
defineEmits<{ aws: [] }>();
const { run, isBusy } = useActions();
const lambda = useServerData("serverless", (api) => (props.aws.ec2 && props.aws.installed ? api.get<Serverless>("/serverless") : Promise.resolve<Serverless>({})));
const already = computed(() => lambda.data.value?.setup === true);

const errors = useFormErrors(["nat"]);
const nat = ref<"instance" | "gateway">("instance");
const asking = ref(false);
const ask = (): void => {
  errors.clear();
  nat.value = lambda.data.value?.nat ?? "instance";
  asking.value = true;
};
const setUp = (): void => void run("serverless", (api) => api.post("/serverless/setup", { nat: nat.value }), { label: already.value ? "Set up Lambda again" : "Set up Lambda", form: errors, refresh: ["serverless"], accepted: () => (asking.value = false) });
</script>

<template>
  <Section v-if="!aws.ec2 || !aws.installed" title="Lambda for the Laravel apps of this server">
    <Status tone="idle">{{ aws.ec2 ? "AWS is not set up yet" : "Not an EC2 instance" }}</Status>
    <p class="mt-2 max-w-[76ch] text-[13px] leading-relaxed text-muted-foreground">
      <template v-if="aws.ec2">Lambda uses the AWS account of the server. Set that up first, with the third policy document attached to the role. <button type="button" class="font-medium text-foreground underline underline-offset-4" @click="$emit('aws')">Set up AWS</button></template>
      <template v-else>Functions join the private network of the server, so it has to be on EC2.</template>
    </p>
  </Section>
  <Remote v-else v-slot="{ data }" :from="lambda" what="Lambda" height="300px">
    <Section title="Lambda" description="A Laravel app can run on AWS Lambda too: a few of its routes, or the whole app behind CloudFront with this server as the fallback. Every deploy here is a deploy there. Its database, Valkey and mail stay on this server.">
      <template #actions><Button :variant="data.setup ? 'outline' : undefined" size="sm" :disabled="isBusy('serverless')" @click="ask"><component :is="data.setup ? RefreshCw : Zap" /> {{ data.setup ? "Set up again" : "Set up Lambda" }}</Button></template>
      <template v-if="data.setup">
        <InfoBanner v-if="data.proxy === false" class="mb-3" variant="destructive">The proxy is not running, so routes sent to Lambda answer 502. Set Lambda up again to put it back.</InfoBanner>
        <Details>
          <DetailRow label="Proxy"><Status :tone="data.proxy ? 'ok' : 'bad'">{{ data.proxy ? "Running" : "Not running" }}</Status></DetailRow>
          <DetailRow label="Way out" hint="To AWS, Stripe and the rest" :value="data.nat === 'gateway' ? 'A NAT gateway, billed by AWS' : 'Through this server'" />
          <DetailRow label="Open to the functions" hint="And only to them" :value="data.ports?.length ? data.ports.map(portName).join(', ') : 'Nothing yet: the first deploy of an app opens what its .env uses'" />
          <DetailRow label="Subnet" :value="`${data.subnet ?? '-'}  ${data.cidr ?? ''}`" mono />
          <DetailRow label="This server, for them" :value="data.private_ip" mono />
          <DetailRow label="Packages" :value="data.bucket" mono />
          <DetailRow label="Set up" :value="ago(data.setup_at)" />
        </Details>
      </template>
      <template v-else>
        <p class="mb-2 text-[13px]">First, in the AWS console:</p>
        <ol class="list-decimal space-y-2 pl-5 text-[13px] leading-relaxed text-muted-foreground">
          <li>Update the policy cipi-app-boundary with the document as it is today: it now lets a function write its logs, join the subnet and read its own parameters.</li>
          <li>Create the policy cipi-server-lambda from the third document, and attach it to the role of the instance.</li>
        </ol>
        <p class="mt-3 text-[13px]"><button type="button" class="font-medium underline underline-offset-4" @click="$emit('aws')">See the documents</button></p>
      </template>
    </Section>
    <Section title="Apps on Lambda" description="Which app runs there, and how. Turn it on from the page of the app, or with serverless: in its cipi.yml." flush>
      <DataTable
        label="Apps on Lambda"
        :rows="data.apps ?? []"
        :row-key="(a) => a.app"
        empty="No app is on Lambda yet."
        :columns="[
          { key: 'app', label: 'App' },
          { key: 'mode', label: 'What runs there' },
          { key: 'version', label: 'Version', align: 'right', mono: true },
        ]"
      >
        <template #app="{ row }"><AppLink :app="row.app" section="serverless" /></template>
        <template #mode="{ row }">
          <template v-if="row.mode === 'primary'"><Status :tone="row.live ? 'ok' : 'warn'">{{ row.live ? "The whole app, live" : "The whole app, but visitors still come here" }}</Status></template>
          <template v-else>Some routes<span class="block font-mono text-xs text-muted-foreground">{{ (row.routes ?? []).join(", ") }}</span></template>
        </template>
        <template #version="{ row }">{{ row.version ?? "-" }}</template>
      </DataTable>
      <template #note><span class="flex flex-wrap items-center gap-x-1.5">Once no app is on it, Lambda is removed on the server: <CopyText value="sudo cipi serverless uninstall" label="command" /></span></template>
    </Section>
  </Remote>
  <FormDialog v-model:open="asking" :title="already ? 'Set up Lambda again' : 'Set up Lambda'" :action="already ? 'Set up again' : 'Set up Lambda'" width="lg" :busy="isBusy('serverless')" :errors="errors" @submit="setUp">
    <p class="text-[13px] leading-relaxed text-muted-foreground">{{ already ? "What is missing is put back. With another way out, the route of the subnet changes." : "It creates a small private subnet, two security groups, a bucket for the packages, a user that may only call the functions, and the proxy that nginx sends routes to. The firewall opens what the functions use, to them alone." }}</p>
    <div>
      <p class="mb-1.5 text-[13px] font-medium">How the functions reach the internet</p>
      <Choices
        v-model="nat"
        label="How the functions reach the internet"
        :options="[
          { value: 'instance', label: 'Through this server', hint: 'Costs nothing more. When the server is down, they have no way out.' },
          { value: 'gateway', label: 'A NAT gateway', hint: 'AWS bills it by the hour and by the gigabyte. It works even with the server down.' },
        ]"
      />
    </div>
  </FormDialog>
</template>
