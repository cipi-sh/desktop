<script setup lang="ts">
import { computed } from "vue";

import { str } from "../../lib/format";
import Remote from "../../ui/Remote.vue";
import Section from "../../ui/Section.vue";
import ServiceList from "../../ui/ServiceList.vue";
import { useServerData } from "../../useServer";
import LogForwarding from "./LogForwarding.vue";
import SwapSection from "./SwapSection.vue";

const services = useServerData("services", (api) => api.get<Record<string, unknown>[]>("/services"));
const listed = computed(() => (services.data.value ?? []).map((s) => ({ name: str(s.name), state: str(s.status) || "unknown", since: s.since })));
</script>

<template>
  <Section title="Services" description="What the server runs for its apps. The checks notify you when one stops." flush>
    <Remote :from="services" what="Services" height="240px" bare><ServiceList :services="listed" /></Remote>
  </Section>
  <SwapSection />
  <LogForwarding />
</template>
