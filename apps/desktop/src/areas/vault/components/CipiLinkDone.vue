<script setup lang="ts">
import { Check as CheckIcon, ClipboardX, Database, Server as ServerIcon, SquareTerminal } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";

import { addLinkedServer, toServerError, type Server } from "@/areas/servers/api";
import { suggestName } from "@/areas/servers/connections/draft";
import Check from "@/areas/servers/ui/Check.vue";
import { useServers } from "@/areas/servers/useServers";
import SecretsNote from "@/components/SecretsNote.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useOnboarding } from "@/composables/useOnboarding";
import type { IpcError } from "@/ipc/client";

import { linkClearClipboard, linkOnClipboard, type LinkOutcome, type LinkPreview } from "../cipiLink";
import { openDatabase } from "../db/open";
import { onDay, plural } from "../lists";
import { openSsh } from "../ssh/open";
import EditorField from "./EditorField.vue";

/** What a link did, where to go from here, and the two things that are left to
 *  the user: the API of the server, and the clipboard. */
const props = defineProps<{ preview: LinkPreview; outcome: LinkOutcome; production: boolean }>();
const emit = defineEmits<{ close: [] }>();

const sums = computed(() =>
  [props.outcome.added && `${plural(props.outcome.added, "item")} added`, props.outcome.updated && `${plural(props.outcome.updated, "item")} updated`].filter(Boolean).join(", "),
);
/** Opens what was saved. On a computer where Cipi was just installed, that is
 *  also the end of its welcome. */
const { needsOnboarding, finish } = useOnboarding();
async function go(open: () => Promise<void>): Promise<void> {
  emit("close");
  if (needsOnboarding.value) await finish();
  await open();
}

// ── the API ──
const { servers, refresh } = useServers();
const origin = (url: string): string => {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
};
const api = computed(() => props.preview.api);
const here = computed(() => servers.value.find((s) => api.value && origin(s.url) === origin(api.value.url)) ?? null);
const name = ref(suggestName(props.preview.server) || (api.value ? suggestName(api.value.url) : ""));
const production = ref(props.production);
const added = ref<Server | null>(null);
const busy = ref(false);
const failure = ref("");
const unreachable = ref(false);
const until = computed(() => (api.value?.expires ? onDay(Date.parse(api.value.expires) / 1000) : ""));
async function connect(unchecked: boolean): Promise<void> {
  busy.value = true;
  failure.value = "";
  try {
    added.value = await addLinkedServer(name.value.trim(), production.value, unchecked);
    await refresh();
  } catch (e) {
    const error = toServerError(e);
    failure.value = error.message;
    unreachable.value = error.connection;
  } finally {
    busy.value = false;
  }
}
async function openServer(id: string): Promise<void> {
  const { router } = await import("@/router");
  await router.push(`/servers/${id}`);
}

// ── the clipboard ──
const clipboard = ref<"" | "full" | "clear">("");
const problem = ref("");
onMounted(async () => {
  if (await linkOnClipboard().catch(() => false)) clipboard.value = "full";
});
async function clear(): Promise<void> {
  try {
    await linkClearClipboard();
    clipboard.value = "clear";
  } catch (e) {
    problem.value = (e as IpcError).message;
  }
}
</script>

<template>
  <div class="space-y-5" data-testid="cipi-link-done">
    <div>
      <p v-if="sums" class="flex items-center gap-2 text-[13.5px]"><CheckIcon class="size-4 shrink-0 text-brand" aria-hidden="true" /> {{ sums }}, in the folder {{ preview.folder }}</p>
      <p v-else class="text-[13.5px] text-muted-foreground">Nothing changed in the vault.</p>
      <div v-if="outcome.ssh_id || outcome.database_id" class="mt-3 flex flex-wrap gap-2">
        <Button v-if="outcome.ssh_id" variant="outline" size="sm" @click="go(() => openSsh({ itemId: outcome.ssh_id! }))"><SquareTerminal /> Open a terminal</Button>
        <Button v-if="outcome.database_id" variant="outline" size="sm" @click="go(() => openDatabase({ itemId: outcome.database_id! }))"><Database /> Open the database</Button>
      </div>
    </div>

    <section v-if="api" class="border bg-card p-4" aria-label="The API of the server" data-testid="cipi-link-api">
      <template v-if="added">
        <p class="flex items-center gap-2 text-[13.5px] font-medium"><CheckIcon class="size-4 shrink-0 text-brand" aria-hidden="true" /> {{ added.name }} is in Servers</p>
        <Button variant="outline" size="sm" class="mt-3" @click="go(() => openServer(added!.id))"><ServerIcon /> Manage it</Button>
      </template>
      <form v-else class="space-y-3.5" @submit.prevent="connect(false)">
        <div>
          <h4 class="text-[13.5px] font-semibold">{{ here ? `Give ${here.name} the token of this link?` : "Add the server to Servers too?" }}</h4>
          <p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            The link has a token for <span class="selectable font-mono text-foreground">{{ api.url }}</span
            >, with full access to the server: apps, deploys, databases, backups.
            {{ until ? `The server takes it until ${until}.` : "It does not expire." }}
            {{ here ? "It takes the place of the one Cipi uses now." : "" }}
          </p>
        </div>
        <div v-if="!here" class="grid items-end gap-4 sm:grid-cols-2">
          <EditorField label="Name" for="link-server"><Input id="link-server" v-model="name" autocomplete="off" spellcheck="false" /></EditorField>
          <div class="pb-2"><Check v-model="production" label="Production" /></div>
        </div>
        <InfoBanner v-if="failure" variant="destructive">
          <p>{{ failure }}</p>
          <Button v-if="unreachable" variant="outline" size="sm" class="mt-2" :disabled="busy" @click="connect(true)">Save without checking</Button>
        </InfoBanner>
        <div class="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" :disabled="busy || (!here && !name.trim())" data-testid="cipi-link-connect">
            <Spinner v-if="busy" class="!size-3.5" /> {{ busy ? "Asking the server" : here ? "Use this token" : "Add to Servers" }}
          </Button>
          <SecretsNote class="min-w-0 flex-1" what="The token" />
        </div>
      </form>
    </section>

    <section v-if="clipboard" class="flex flex-wrap items-center gap-3 border border-warning/40 bg-warning/10 px-4 py-3" data-testid="cipi-link-clipboard">
      <p class="min-w-0 flex-1 text-[13px]">{{ clipboard === "full" ? "The link, or its code, is still on your clipboard." : "The clipboard is empty." }}</p>
      <Button v-if="clipboard === 'full'" variant="outline" size="sm" @click="clear"><ClipboardX /> Clear it</Button>
      <p v-if="problem" role="alert" class="w-full text-[13px] text-destructive">{{ problem }}</p>
    </section>

    <p class="text-xs leading-relaxed text-muted-foreground">The link still opens with its code. Delete the messages that have the two.</p>
  </div>
</template>
