<script setup lang="ts">
import { computed } from "vue";

import InfoBanner from "@/components/ui/InfoBanner.vue";

import { readCurl, toLaravelHttp } from "../lib/curl";
import { toPhp } from "../lib/data";
import { useTool } from "../lib/frame";
import { kept } from "../lib/kept";
import { errorText } from "../lib/words";
import Editor from "../ui/Editor.vue";
import NextSteps, { type Step } from "../ui/NextSteps.vue";
import Output from "../ui/Output.vue";
import Panes from "../ui/Panes.vue";

const text = kept("curl.text", "");
const result = computed(() => {
  if (!text.value.trim()) return { value: "", problem: null, ignored: [] as string[], token: "" };
  try {
    const read = readCurl(text.value);
    const sent = read.headers.find(([name]) => name.toLowerCase() === "authorization")?.[1] ?? "";
    return { value: toLaravelHttp(read, toPhp), problem: null, ignored: read.ignored, token: /^bearer\s+[\w-]+\.[\w-]+\.[\w-]*$/i.test(sent) ? sent : "" };
  } catch (error) {
    return { value: "", problem: errorText(error), ignored: [] as string[], token: "" };
  }
});

const next = computed<Step[]>(() =>
  result.value.value ? [{ tool: "request", act: "Open it as a request", text: text.value }, { tool: "jwt", act: "Read its token", text: result.value.token }] : [],
);

useTool("curl", {
  take: (given) => void (text.value = given),
  example: () =>
    void (text.value = `curl -X POST https://api.example.com/v1/orders \\\n  -H 'Authorization: Bearer example-token' \\\n  -H 'Accept: application/json' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"sku": "BOOT-42", "qty": 1, "gift": {"wrap": true, "note": "Happy birthday"}}'`),
  clear: () => void (text.value = ""),
  empty: () => !text.value,
});
</script>

<template>
  <div class="space-y-4">
    <Panes>
      <Editor v-model="text" label="curl command" autofocus :invalid="!!result.problem" :placeholder="'curl -X POST https://api.example.com/orders \\\n  -H \'Authorization: Bearer …\' \\\n  -d \'{&quot;qty&quot;: 1}\''" />
      <Output fill label="Laravel" :value="result.value" :problem="result.problem" :wrap="false" placeholder="The same request with the Http facade appears here." />
    </Panes>
    <InfoBanner v-if="result.ignored.length" variant="warning">Left out, because it is not known here: {{ result.ignored.join(", ") }}</InfoBanner>
    <NextSteps :steps="next" />
    <p class="text-xs leading-relaxed text-muted-foreground">Browsers copy one from their Network panel, with Copy as cURL. It has your cookies and your token in it: take them out before you share the result.</p>
  </div>
</template>
