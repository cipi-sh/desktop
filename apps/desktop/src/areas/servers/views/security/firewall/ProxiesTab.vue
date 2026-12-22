<script setup lang="ts">
import type { Firewall } from "../../../lib/firewall";
import ProtocolsSection from "./ProtocolsSection.vue";
import RealAddress from "./RealAddress.vue";

defineProps<{ firewall: Firewall }>();
</script>

<template>
  <RealAddress :real="firewall.real_ip ?? null" />
  <ProtocolsSection :protocols="firewall.protocols ?? null" />
</template>
