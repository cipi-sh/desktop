<script setup lang="ts">
import { computed } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import TextArea from "@/areas/servers/ui/TextArea.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { readCurl, toLaravelHttp } from "../lib/curl";
import { toPhp } from "../lib/data";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";
import Output from "../ui/Output.vue";

const text = kept("curl.text", "");
const result = computed(() => {
  if (!text.value.trim()) return { value: "", problem: null, ignored: [] as string[] };
  try {
    const read = readCurl(text.value);
    return { value: toLaravelHttp(read, toPhp), problem: null, ignored: read.ignored };
  } catch (error) {
    return { value: "", problem: errorText(error), ignored: [] as string[] };
  }
});
</script>

<template>
  <div class="space-y-5">
    <Field v-slot="{ id }" label="curl command" hint="Browsers copy one from their Network panel, with Copy as cURL. Look for passwords and cookies in it before you paste the result anywhere.">
      <TextArea :id="id" class="bg-card" v-model="text" mono :rows="7" autofocus placeholder="curl -X POST https://api.example.com/orders -H 'Authorization: Bearer …' -d '{&quot;qty&quot;: 1}'" />
    </Field>
    <Output label="Laravel" :value="result.value" :problem="result.problem" :wrap="false" />
    <InfoBanner v-if="result.ignored.length" variant="warning">Left out, because it is not known here: {{ result.ignored.join(", ") }}</InfoBanner>
  </div>
</template>
