<script setup lang="ts">
import { ChevronRight, ExternalLink, EyeOff, FileCode2, RotateCcw, Settings2, Sparkles, SquareTerminal } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";
import { humaniseAgo } from "@/lib/utils";

import type { Finding } from "../backend";
import { adviceOf, commandOf, pageOf } from "../lib/advice";
import SeverityTag from "./SeverityTag.vue";

/** One problem: what it is at a glance, and what to do about it inside. */
const props = defineProps<{ finding: Finding; open: boolean; /** It came after the last time the user looked. */ fresh: boolean }>();
const emit = defineEmits<{ toggle: []; file: []; settings: []; run: [command: string, label: string]; ask: []; ignore: [why: string | null] }>();

const f = computed(() => props.finding);
const advice = computed(() => adviceOf(f.value));
const command = computed(() => commandOf(f.value));
const page = computed(() => pageOf(f.value));
const about = computed(() => {
  const { place, package: p } = f.value;
  if (p) return `${p.version}${p.fixed ? ` → ${p.fixed}` : ""}${p.dev ? ", only for development" : ""}`;
  return place ? `${place.path}${place.line ? `:${place.line}` : ""}` : f.value.more.length ? `${f.value.more.length} in all` : "";
});
/** A file there is something to see in. */
const file = computed(() => (f.value.place && !f.value.package && !page.value && /\.\w+$/.test(f.value.place.path) ? f.value.place.path : null));
const SOME = 6;
const all = ref(false);
const more = computed(() => (all.value ? f.value.more : f.value.more.slice(0, SOME)));
const REASONS = ["It is not a problem here", "I know, and it is fine", "Later"];
const read = (): void => void (f.value.link && toastOnError("Couldn't open the page", () => openInBrowser(f.value.link!)));
</script>

<template>
  <li :class="open && 'bg-background'" :data-testid="`finding-${finding.rule}`">
    <button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/50" :aria-expanded="open" @click="emit('toggle')">
      <ChevronRight class="size-4 shrink-0 text-faint transition-transform" :class="open && 'rotate-90'" aria-hidden="true" />
      <SeverityTag :severity="finding.severity" class="w-16" />
      <span class="min-w-0 max-w-[62%] shrink-0 truncate text-[14px] font-medium">{{ finding.title }}</span>
      <span v-if="fresh" class="shrink-0 bg-live px-1.5 py-0.5 text-[11px] font-semibold text-[#14201A]">New</span>
      <span class="min-w-0 flex-1 truncate text-right font-mono text-[12px] text-muted-foreground" :title="about">{{ about }}</span>
    </button>
    <div v-if="open" class="flex flex-col gap-4 pb-5 pl-11 pr-5 pt-1">
      <pre v-if="finding.detail && finding.place?.line" class="scrollbar-slim overflow-x-auto border bg-card px-3 py-2 font-mono text-[12.5px]"><span class="mr-4 select-none text-faint">{{ finding.place.line }}</span>{{ finding.detail }}</pre>
      <p v-else-if="finding.detail" class="max-w-prose break-words text-[13.5px]">{{ finding.detail }}</p>
      <ul v-if="finding.more.length" class="flex flex-col gap-1 font-mono text-[12px] text-muted-foreground"><li v-for="m in more" :key="m" class="break-words">{{ m }}</li><li v-if="finding.more.length > SOME"><button type="button" class="font-sans text-[13px] font-medium text-brand hover:underline" @click="all = !all">{{ all ? "Show fewer" : `Show all ${finding.more.length}` }}</button></li></ul>
      <dl v-if="advice.why || advice.fix" class="grid max-w-prose gap-3 text-[13.5px] leading-relaxed">
        <div v-if="advice.why"><dt class="font-semibold">Why it matters</dt><dd class="text-muted-foreground">{{ advice.why }}</dd></div>
        <div v-if="advice.fix"><dt class="font-semibold">What to do</dt><dd class="text-muted-foreground">{{ advice.fix }}</dd></div>
      </dl>
      <p v-if="finding.ignored" class="text-[13px] text-muted-foreground">You left it alone {{ humaniseAgo(finding.ignored.at) }}{{ finding.ignored.why ? `: ${finding.ignored.why}` : "" }}.</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button v-if="finding.ignored" size="sm" variant="outline" data-testid="again" @click="emit('ignore', null)"><RotateCcw />Look at it again</Button>
        <template v-else>
          <Button v-if="command" size="sm" :title="command.run" data-testid="fix" @click="emit('run', command.run, command.label)"><SquareTerminal />{{ command.label }}</Button>
          <Button v-if="file" size="sm" :variant="command ? 'outline' : 'default'" data-testid="open-file" @click="emit('file')"><FileCode2 />Open the file</Button>
          <Button v-if="page" size="sm" variant="outline" data-testid="open-settings" @click="emit('settings')"><Settings2 />Open the settings</Button>
          <Button size="sm" variant="outline" data-testid="ask" @click="emit('ask')"><Sparkles />Ask the assistant</Button>
          <Button v-if="finding.link" size="sm" variant="ghost" @click="read"><ExternalLink />{{ finding.rule.startsWith("open/") ? "See it" : "Read more" }}</Button>
          <span class="flex-1" />
          <DropdownMenu>
            <DropdownMenuTrigger as-child><Button size="sm" variant="ghost" class="text-muted-foreground" data-testid="ignore"><EyeOff />Leave it alone</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-60"><p class="px-2 pb-1 pt-1.5 text-[12px] text-faint">Why?</p><DropdownMenuItem v-for="r in REASONS" :key="r" @select="emit('ignore', r)">{{ r }}</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenu>
        </template>
      </div>
      <p class="text-[12px] text-faint">Found {{ humaniseAgo(finding.since) }} by {{ { checkpoint: "Checkpoint", osv: "osv.dev", wordpress: "WordPress.org", cipi: "Cipi" }[finding.source] }}</p>
    </div>
  </li>
</template>
