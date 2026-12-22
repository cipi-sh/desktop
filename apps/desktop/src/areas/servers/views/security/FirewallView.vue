<script setup lang="ts">
import { computed } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";

import { bansOf, locksOf, type Firewall } from "../../lib/firewall";
import CopyText from "../../ui/CopyText.vue";
import PageTabs from "../../ui/PageTabs.vue";
import Remote from "../../ui/Remote.vue";
import ServerPage from "../../ui/ServerPage.vue";
import { useServerData } from "../../useServer";
import { useTab } from "../../useTab";
import BansTab from "./firewall/BansTab.vue";
import ProxiesTab from "./firewall/ProxiesTab.vue";
import RulesTab from "./firewall/RulesTab.vue";

const firewall = useServerData("firewall", (api) => api.get<Firewall>("/firewall"));
const tab = useTab(["rules", "bans", "proxies"]);
const banned = computed(() => (firewall.data.value ? bansOf(firewall.data.value).length : undefined));
const locks = computed(() => (firewall.data.value ? locksOf(firewall.data.value) : []));
</script>

<template>
  <ServerPage title="Firewall" :refreshing="firewall.refreshing.value" @refresh="firewall.refresh()">
    <template #tabs>
      <PageTabs
        v-model="tab"
        label="Firewall"
        :tabs="[
          { value: 'rules', label: 'Ports' },
          { value: 'bans', label: 'Bans', count: banned },
          { value: 'proxies', label: 'Proxies and protocols' },
        ]"
      />
    </template>
    <Remote v-slot="{ data }" :from="firewall" what="Firewall" height="320px">
      <InfoBanner v-if="data.ufw.installed && !data.ufw.active" variant="destructive">
        The firewall is not active: its rules are kept, but nothing is filtered. Turn it on, on the server: <CopyText value="sudo ufw enable" label="command" />
      </InfoBanner>
      <InfoBanner v-if="locks.length">
        <p v-for="lock in locks" :key="lock.what">
          Zero Trust keeps {{ lock.what }} to {{ lock.by.join(" and ") }}, closed to everyone else. To open it, on the server: <template v-for="(c, i) in lock.commands" :key="c">{{ i ? " and " : "" }}<CopyText :value="c" label="command" /></template>
        </p>
      </InfoBanner>
      <RulesTab v-if="tab === 'rules'" :firewall="data" />
      <BansTab v-else-if="tab === 'bans'" :firewall="data" />
      <ProxiesTab v-else :firewall="data" />
    </Remote>
  </ServerPage>
</template>
