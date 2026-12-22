<script setup lang="ts">
import Check from "../../../../ui/Check.vue";
import Section from "../../../../ui/Section.vue";
import TagInput from "../../../../ui/TagInput.vue";
import { agentProblem, BOTS, pathProblem, type Rules } from "./rules";

/** Bots one does not want and paths nobody should ask for: nginx refuses them alone. */
defineProps<{ rules: Rules; lists: readonly string[]; maxPaths: number; maxBots: number }>();
const emit = defineEmits<{ change: [(rules: Rules) => void] }>();

const toggle = (list: string, on: boolean): void =>
  emit("change", (rules) => {
    rules.bots.lists = on ? [...rules.bots.lists, list] : rules.bots.lists.filter((l) => l !== list);
  });
</script>

<template>
  <div class="grid items-start gap-8 lg:grid-cols-2 [&>*]:min-w-0">
    <Section title="Bots" description="Refused by the name they give. One that lies is for the firewall to catch.">
      <div class="space-y-3.5">
        <Check v-for="list in lists" :key="list" :model-value="rules.bots.lists.includes(list)" :label="BOTS[list]?.label ?? list" :hint="BOTS[list]?.hint" @update:model-value="toggle(list, $event)" />
        <div>
          <p class="mb-1.5 border-t pt-3.5 text-[13px] font-medium">Others, by a word of their user agent</p>
          <TagInput :model-value="rules.bots.custom" label="Other bots, by a word of their user agent" placeholder="SemrushBot" :check="agentProblem" :max="maxBots" @update:model-value="emit('change', (all) => void (all.bots.custom = $event))" />
        </div>
      </div>
    </Section>
    <Section title="Blocked paths" description="Paths nobody should ask for, refused without running anything.">
      <TagInput :model-value="rules.block" label="Blocked paths" placeholder="/.env, /.git/*, /backup.sql" :check="pathProblem" :max="maxPaths" @update:model-value="emit('change', (all) => void (all.block = $event))" />
      <p class="mt-1.5 text-xs text-muted-foreground">A * stands for anything.</p>
    </Section>
  </div>
</template>
