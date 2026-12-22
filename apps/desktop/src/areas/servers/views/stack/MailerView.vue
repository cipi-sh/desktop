<script setup lang="ts">
import { computed } from "vue";

import type { Mailer } from "../../lib/mailer";
import PageTabs from "../../ui/PageTabs.vue";
import Remote from "../../ui/Remote.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useServerData } from "../../useServer";
import { useTab } from "../../useTab";
import Deliveries from "./mailer/Deliveries.vue";
import InstallMailer from "./mailer/InstallMailer.vue";
import MailService from "./mailer/MailService.vue";
import Readiness from "./mailer/Readiness.vue";
import Senders from "./mailer/Senders.vue";

const mailer = useServerData("mailer", (api) => api.get<Mailer>("/mailer"));
const tab = useTab(["senders", "deliveries", "service"]);
const installed = computed(() => mailer.data.value?.installed === true);
</script>

<template>
  <ServerPage title="Mailer" :refreshing="mailer.refreshing.value" @refresh="mailer.refresh()">
    <template v-if="installed" #tabs>
      <PageTabs
        v-model="tab"
        label="Mailer"
        :tabs="[
          { value: 'senders', label: 'Domains and users' },
          { value: 'deliveries', label: 'Deliveries', count: mailer.data.value?.queue || undefined },
          { value: 'service', label: 'Service' },
        ]"
      />
    </template>
    <Remote v-slot="{ data }" :from="mailer" what="Mailer" height="260px">
      <template v-if="!data.installed">
        <InstallMailer />
        <Readiness auto />
      </template>
      <Senders v-else-if="tab === 'senders'" :mailer="data" />
      <Deliveries v-else-if="tab === 'deliveries'" />
      <MailService v-else :mailer="data" />
    </Remote>
  </ServerPage>
</template>
