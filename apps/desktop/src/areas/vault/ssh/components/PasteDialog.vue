<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";

import { useSessions } from "../sessions";

/** Shows several lines before they go into a production server: each one could
 *  run as soon as it lands. */
const { pasteAsk } = useSessions();
const open = computed({
  get: () => pasteAsk.value !== null,
  set: (isOpen) => {
    if (!isOpen) done();
  },
});

function done(): void {
  const pane = pasteAsk.value?.pane;
  pasteAsk.value = null;
  pane?.focus();
}
function paste(): void {
  const ask = pasteAsk.value;
  if (ask) ask.pane.paste(ask.text, true);
  done();
}
</script>

<template>
  <DialogFrame v-model:open="open" :title="`Paste ${pasteAsk?.lines} lines into production?`" width="lg">
    <p class="text-[13px] leading-relaxed text-muted-foreground">
      On <span class="font-semibold text-foreground">{{ pasteAsk?.session.name }}</span
      >, every line can run as soon as it is pasted. This is what goes in:
    </p>
    <pre class="terminal selectable mt-3 max-h-[320px] overflow-auto whitespace-pre-wrap break-all px-4 py-3">{{
      pasteAsk?.text
    }}</pre>
    <template #footer>
      <Button variant="outline" @click="done">Don't paste</Button>
      <Button variant="destructive" data-testid="ssh-paste" @click="paste">Paste {{ pasteAsk?.lines }} lines</Button>
    </template>
  </DialogFrame>
</template>
