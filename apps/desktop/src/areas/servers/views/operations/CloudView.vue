<script setup lang="ts">
import type { Aws } from "../../lib/cloud";
import PageTabs from "../../ui/PageTabs.vue";
import Remote from "../../ui/Remote.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useServerData } from "../../useServer";
import { useTab } from "../../useTab";
import AwsTab from "./cloud/AwsTab.vue";
import LambdaTab from "./cloud/LambdaTab.vue";

const aws = useServerData("aws", (api) => api.get<Aws>("/aws"));
const tab = useTab(["aws", "lambda"]);
</script>

<template>
  <ServerPage title="Cloud" :refreshing="aws.refreshing.value" @refresh="aws.refresh()">
    <template #tabs>
      <PageTabs
        v-model="tab"
        label="Cloud"
        :tabs="[
          { value: 'aws', label: 'AWS' },
          { value: 'lambda', label: 'Lambda' },
        ]"
      />
    </template>
    <Remote v-slot="{ data }" :from="aws" what="AWS" height="300px">
      <AwsTab v-if="tab === 'aws'" :aws="data" />
      <LambdaTab v-else :aws="data" @aws="tab = 'aws'" />
    </Remote>
  </ServerPage>
</template>
