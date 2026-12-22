<script setup lang="ts">
import { Copy } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { copyWithToast } from "@/lib/toastActions";

import Secret from "../../ui/Secret.vue";
import type { Result } from "../lib/running";

/** What an action answered: a password, the lines of an .env file, a zone. Or
 *  that the provider is still at it, and then how it ended. */
const props = defineProps<{ result: Result; provider: string }>();
defineEmits<{ close: []; again: [] }>();

const lines = computed(() => props.result.data?.lines ?? null);
/** All the lines as one would write them down; upper case names are those of an
 *  .env file. */
const written = computed(() => (lines.value ?? []).map(({ label, value }) => (/^[A-Z][A-Z0-9_]*$/.test(label) ? `${label}=${value}` : label ? `${label}: ${value}` : value)).join("\n"));
const text = computed(() => props.result.data?.text ?? null);
</script>

<template>
  <DialogFrame open :title="result.title" :width="text !== null ? 'xl' : 'lg'" @update:open="$emit('close')">
    <div class="space-y-4" data-testid="provider-result">
      <InfoBanner v-if="result.message">{{ result.message }}</InfoBanner>
      <p v-if="result.waiting" class="flex items-center gap-2.5 text-[13px] text-muted-foreground" role="status">
        <Spinner class="size-4" /> {{ provider }} is still working on it. You can close this: you will be told when it is done.
      </p>
      <InfoBanner v-if="result.problem" variant="warning">{{ result.problem }}</InfoBanner>
      <div v-if="lines?.length" class="border"><Secret v-for="(line, i) in lines" :key="i" :label="line.label || `Line ${i + 1}`" :value="line.value" /></div>
      <p v-else-if="lines" class="text-[13px] text-muted-foreground">{{ provider }} has nothing to say about it.</p>
      <template v-if="text !== null">
        <pre v-if="text" class="terminal selectable scrollbar-slim max-h-[46vh] overflow-auto whitespace-pre-wrap break-words p-4 [font-variant-ligatures:none]">{{ text }}</pre>
        <p v-else class="text-[13px] text-muted-foreground">{{ provider }} has nothing to say about it.</p>
      </template>
    </div>
    <template v-if="result.data" #footer-start>Cipi does not keep this</template>
    <template #footer>
      <Button v-if="text || (lines?.length ?? 0) > 1" variant="outline" @click="copyWithToast(text ?? written, { title: 'Copied' })"><Copy /> Copy all</Button>
      <Button v-if="result.problem" variant="outline" @click="$emit('again')">Ask again</Button>
      <Button @click="$emit('close')">{{ result.waiting ? "Close" : "Done" }}</Button>
    </template>
  </DialogFrame>
</template>
