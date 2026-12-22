<script setup lang="ts">
import Button from "@/components/ui/Button.vue";

import { str } from "../../../lib/format";
import Section from "../../../ui/Section.vue";
import PhpSettings from "../../stack/PhpSettings.vue";
import { useDialogs } from "../dialogs";
import { useApp } from "../useApp";

const { app, name } = useApp();
const { editing } = useDialogs();
</script>

<template>
  <Section title="Version" description="What runs the requests, the workers and the cron of this app.">
    <div class="flex items-center gap-4 text-[13px]">
      <span class="flex-1 font-medium">PHP {{ str(app.php) || "unknown" }}</span>
      <Button variant="outline" size="sm" @click="editing = true">Change version</Button>
    </div>
  </Section>
  <PhpSettings :app="name" />
</template>
