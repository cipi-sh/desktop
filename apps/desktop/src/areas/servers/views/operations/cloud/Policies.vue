<script setup lang="ts">
import { computed, ref } from "vue";

import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import type { PolicyDoc } from "../../../lib/cloud";
import Section from "../../../ui/Section.vue";
import Terminal from "../../../ui/Terminal.vue";

/** The documents to paste in the AWS console, one at a time. */
const props = defineProps<{ docs: PolicyDoc[] }>();
const chosen = ref(props.docs[0]?.name ?? "");
const doc = computed(() => props.docs.find((d) => d.name === chosen.value) ?? props.docs[0]);
</script>

<template>
  <Section title="Policy documents" description="To paste in the AWS console, with the account of this server filled in.">
    <SegmentedControl v-model="chosen" variant="plain" size="sm" aria-label="Policy document" :options="docs.map((d) => ({ value: d.name, label: d.name }))" />
    <p class="mb-3 mt-3 text-[13px] text-muted-foreground">{{ doc?.what }}</p>
    <Terminal v-if="doc" :key="doc.name" :lines="doc.json" :title="doc.name" height="280px" />
  </Section>
</template>
