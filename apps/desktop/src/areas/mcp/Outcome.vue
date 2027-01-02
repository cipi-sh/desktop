<script setup lang="ts">
import { Check, CircleAlert, ExternalLink, LogIn } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { openInBrowser } from "@/ipc/client";

import type { Server } from "./api";
import type { Servers } from "./useServers";
import { plural } from "./words";

/** How a server answered when it was tried, and what to do about it. */
const props = defineProps<{ server: Server; servers: Servers }>();

const trouble = computed(() => props.servers.troubles[props.server.id]);
const signing = computed(() => (props.servers.signing.value?.id === props.server.id ? props.servers.signing.value : null));
const trying = computed(() => props.servers.trying.has(props.server.id));
const lines = computed(() => {
  const [first = "", ...rest] = (trouble.value?.message ?? "").split("\n");
  return { first, rest: rest.join("\n") };
});
const tools = computed(() => props.server.offer?.tools ?? []);
</script>

<template>
  <div aria-live="polite" data-testid="mcp-outcome">
    <div v-if="signing" class="flex items-start gap-3">
      <Spinner class="mt-0.5 size-4 shrink-0" />
      <div class="min-w-0 flex-1">
        <p class="text-[13.5px] font-semibold">{{ signing.page ? "Finish in your browser" : "Asking where to sign in…" }}</p>
        <p class="mt-0.5 text-[12.5px] text-muted-foreground">Say yes there, then come back. One sign-in is enough for every assistant.</p>
        <div class="mt-2.5 flex gap-2">
          <Button v-if="signing.page" size="sm" variant="outline" @click="openInBrowser(signing.page)"><ExternalLink />Open the page again</Button>
          <Button size="sm" variant="ghost" @click="servers.stop()">Stop</Button>
        </div>
      </div>
    </div>
    <div v-else-if="trying" class="flex items-start gap-3">
      <Spinner class="mt-0.5 size-4 shrink-0" />
      <div><p class="text-[13.5px] font-semibold">{{ server.kind === "command" ? "Starting it…" : "Asking it for its tools…" }}</p>
        <p v-if="server.kind === 'command'" class="mt-0.5 text-[12.5px] text-muted-foreground">The first time, its package is downloaded. It can take a minute.</p></div>
    </div>
    <div v-else-if="trouble?.code === 'sign_in'" class="flex items-start gap-3">
      <LogIn class="mt-0.5 size-4 shrink-0 text-brand" />
      <div class="min-w-0 flex-1">
        <p class="text-[13.5px] font-semibold">Sign in to use it</p>
        <p class="mt-0.5 text-[12.5px] text-muted-foreground">Your browser opens on its own page. Cipi keeps the access in the keychain of this computer, never your password.</p>
        <Button size="sm" class="mt-2.5" data-testid="mcp-sign" @click="servers.sign(server.id)">Sign in in the browser</Button>
      </div>
    </div>
    <div v-else-if="trouble" class="flex items-start gap-3">
      <CircleAlert class="mt-0.5 size-4 shrink-0 text-destructive" />
      <div class="min-w-0 flex-1">
        <p class="text-[13.5px] font-semibold">{{ lines.first }}</p>
        <pre v-if="lines.rest" class="scrollbar-slim mt-2 max-h-40 select-text overflow-auto whitespace-pre-wrap border bg-muted/50 px-3 py-2 font-mono text-[11.5px] leading-relaxed">{{ lines.rest }}</pre>
        <div class="mt-2.5 flex flex-wrap gap-2"><Button size="sm" variant="outline" @click="servers.tryOut(server.id)">Try again</Button><slot name="fix" /></div>
      </div>
    </div>
    <div v-else-if="server.offer" class="flex items-start gap-3">
      <Check class="mt-0.5 size-4 shrink-0 text-success" />
      <div class="min-w-0 flex-1">
        <p class="text-[13.5px] font-semibold">{{ tools.length ? `It works, with ${plural(tools.length, "tool")}` : "It works. It has no tools, only things to read" }}</p>
        <slot name="works" />
      </div>
    </div>
    <slot v-else name="idle" />
  </div>
</template>
