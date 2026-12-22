<script setup lang="ts">
import Section from "../../../ui/Section.vue";
import CommandRunner from "../tools/CommandRunner.vue";
</script>

<template>
  <Section title="Artisan" description="Runs in the live release as the user of the app. A command that asks something gets no answer, so add --force or --no-interaction.">
    <CommandRunner kind="artisan" prefix="php artisan" />
  </Section>
</template>
