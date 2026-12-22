<script setup lang="ts">
import {
  BookmarkPlus,
  Columns2,
  Ellipsis,
  Eraser,
  MousePointer2,
  Pencil,
  Power,
  RotateCcw,
  Rows2,
  Search,
  TextQuote,
  Unplug,
  ZoomIn,
  ZoomOut,
} from "lucide-vue-next";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { registerViewActions } from "@/lib/shortcuts/useViewActions";
import { cn } from "@/lib/utils";

import ConnectProgress from "../components/ConnectProgress.vue";
import EnvironmentMark from "../components/EnvironmentMark.vue";
import FilesPane from "../components/FilesPane.vue";
import PasteDialog from "../components/PasteDialog.vue";
import SessionStatus from "../components/SessionStatus.vue";
import SnippetsPanel from "../components/SnippetsPanel.vue";
import SshPage from "../components/SshPage.vue";
import TerminalPane from "../components/TerminalPane.vue";
import TerminalSearch from "../components/TerminalSearch.vue";
import { focusedPane, MAX_PANES, useSessions, type SessionView } from "../sessions";
import { copyOnSelect, snippetsShown, zoom } from "../settings";
import type { Pane } from "../terminal";

const route = useRoute();
const router = useRouter();
const ssh = useSessions();

const key = computed(() => String(route.params.key ?? ""));
const session = computed(() => ssh.sessions.value.find((s) => s.key === key.value));
watch(session, (now) => !now && ssh.sessions.value.length === 0 && void router.replace("/vault/ssh"));
onMounted(() => !session.value && void router.replace("/vault/ssh"));

const panes = computed(() => (session.value ? ssh.panesOf(session.value) : []));
const pane = computed(() => (session.value ? focusedPane(session.value) : undefined));
const terminal = computed(() => session.value?.view === "terminal");
/** Something to come back to, so a new attempt goes over it and not instead. */
const started = computed(() => panes.value.length > 0 || session.value?.files !== null);
const adhoc = computed(() => (session.value?.source.kind === "adhoc" ? session.value.source : null));
const failed = computed(() => session.value?.attempt.state === "failed");
/** Whether the user would rather not decide about a host's key. */
const dismissed = ref(false);
const asking = computed(() => session.value?.attempt.hostKey != null && !dismissed.value);

const searching = ref(false);
const search = ref<InstanceType<typeof TerminalSearch> | null>(null);
const filesPane = ref<InstanceType<typeof FilesPane> | null>(null);
watch([key, terminal], () => (searching.value = false));

function find(): void {
  if (!terminal.value) filesPane.value?.find();
  else if (searching.value) search.value?.focus();
  else if (pane.value) searching.value = true;
}
function terminalAt(folder: string): void {
  const s = session.value;
  if (!s?.id) return;
  ssh.show(s, "terminal");
  if (panes.value.length < MAX_PANES && panes.value.some((p) => p.state.state === "open" && p !== pane.value)) {
    ssh.split(s, "right");
  }
  pane.value?.type(`cd '${folder.replace(/'/g, String.raw`'\''`)}'`, true);
}
function again(p: Pane): void {
  if (session.value?.id) void p.open(session.value.id);
}
function toggleCopy(): void {
  copyOnSelect.value = !copyOnSelect.value;
}

let forget: () => void = () => {};
onMounted(() => {
  forget = registerViewActions({
    find,
    create: () => void router.push("/vault/ssh"),
    refresh: () => {
      if (!terminal.value) filesPane.value?.refresh();
    },
  });
});
onUnmounted(() => forget());
</script>

<template>
  <SshPage :title="session?.name ?? 'SSH'">
    <template v-if="session" #actions>
      <EnvironmentMark v-if="!terminal || !panes.length" :environment="session.environment" class="mr-1" />
      <template v-if="terminal && panes.length">
        <Button
          variant="ghost"
          size="icon"
          class="size-8"
          aria-label="Split to the right"
          title="Split to the right"
          :disabled="session.state !== 'open' || panes.length >= MAX_PANES"
          @click="ssh.split(session, 'right')"
        >
          <Columns2 />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="size-8"
          aria-label="Split down"
          title="Split down"
          :disabled="session.state !== 'open' || panes.length >= MAX_PANES"
          @click="ssh.split(session, 'down')"
        >
          <Rows2 />
        </Button>
        <Button variant="ghost" size="icon" class="size-8" aria-label="Find" title="Find" @click="find"><Search /></Button>
        <Button
          variant="ghost"
          size="icon"
          :class="cn('size-8', snippetsShown && 'bg-selected text-brand hover:bg-selected hover:text-brand')"
          :aria-pressed="snippetsShown"
          aria-label="Snippets"
          title="Snippets"
          @click="snippetsShown = !snippetsShown"
        >
          <TextQuote />
        </Button>
      </template>
      <SegmentedControl
        :model-value="session.view"
        :options="[
          { value: 'terminal', label: 'Terminal' },
          { value: 'files', label: 'Files' },
        ]"
        variant="plain"
        size="md"
        aria-label="View"
        :disabled="session.state === 'connecting' && !started"
        @update:model-value="ssh.show(session, $event as SessionView)"
      />
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button variant="outline" size="icon" class="size-[34px]" aria-label="More" title="More"><Ellipsis /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-60">
          <DropdownMenuItem v-if="adhoc" as-child>
            <RouterLink
              :to="{ path: '/vault/ssh/new', query: { host: adhoc.host, port: adhoc.port, username: adhoc.username } }"
            >
              <BookmarkPlus class="size-4" /> Save to the vault
            </RouterLink>
          </DropdownMenuItem>
          <DropdownMenuItem v-else as-child>
            <RouterLink :to="`/vault/ssh/${session.itemId}`"><Pencil class="size-4" /> Connection details</RouterLink>
          </DropdownMenuItem>
          <template v-if="terminal">
            <DropdownMenuSeparator />
            <DropdownMenuItem @select.prevent="zoom(1)"><ZoomIn class="size-4" /> Bigger text</DropdownMenuItem>
            <DropdownMenuItem @select.prevent="zoom(-1)"><ZoomOut class="size-4" /> Smaller text</DropdownMenuItem>
            <DropdownMenuItem role="menuitemcheckbox" :aria-checked="copyOnSelect" @select.prevent="toggleCopy">
              <MousePointer2 class="size-4" /> Copy on select
              <span class="ml-auto text-xs text-muted-foreground">{{ copyOnSelect ? "On" : "Off" }}</span>
            </DropdownMenuItem>
            <DropdownMenuItem @select="pane?.clear()"><Eraser class="size-4" /> Clear the screen</DropdownMenuItem>
          </template>
          <DropdownMenuSeparator />
          <DropdownMenuItem v-if="session.state === 'closed'" @select="ssh.connect(session)">
            <RotateCcw class="size-4" /> Reconnect
          </DropdownMenuItem>
          <DropdownMenuItem class="text-destructive" @select="ssh.close(session)">
            <Power class="size-4" /> Disconnect
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </template>

    <div v-if="session" :key="session.key" class="flex h-full min-h-0 flex-col" data-testid="ssh-session">
      <div v-if="!started" class="min-h-0 flex-1 overflow-y-auto px-6 py-10">
        <div class="mx-auto max-w-[520px]">
          <h3 class="font-display text-xl font-bold tracking-tight">
            {{ failed && !asking ? `Not connected to ${session.name}` : `Connecting to ${session.name}` }}
          </h3>
          <p class="mt-1 font-mono text-xs text-muted-foreground">{{ session.address }}</p>
          <ConnectProgress
            v-model:dismissed="dismissed"
            class="mt-6"
            :attempt="session.attempt"
            @answer="ssh.answer(session, $event)"
            @trust="ssh.trust(session)"
          />
          <div class="mt-6 flex gap-2">
            <template v-if="failed && !asking">
              <Button @click="ssh.connect(session)"><RotateCcw /> Try again</Button>
              <Button v-if="session.itemId" variant="outline" @click="router.push(`/vault/ssh/${session.itemId}?edit=1`)">
                <Pencil /> Edit the connection
              </Button>
              <Button variant="ghost" @click="ssh.close(session)">Close the tab</Button>
            </template>
            <Button v-else-if="!failed && !session.attempt.question" variant="ghost" @click="ssh.close(session)">Cancel</Button>
          </div>
        </div>
      </div>

      <template v-else>
        <div class="flex min-h-0 flex-1">
          <div v-if="terminal" class="relative flex min-w-0 flex-1 flex-col bg-terminal">
            <TerminalSearch
              v-if="searching && pane"
              ref="search"
              :key="pane.id"
              :pane="pane"
              @close="searching = false"
            />
            <div class="flex min-h-0 flex-1 gap-px bg-white/15">
              <div v-for="(column, i) in session.columns" :key="column[0]?.id ?? i" class="flex min-w-0 flex-1 basis-0 flex-col gap-px">
                <TerminalPane
                  v-for="p in column"
                  :key="p.id"
                  :pane="p"
                  :several="panes.length > 1"
                  :focused="p.id === pane?.id"
                  @close="ssh.closePane(session, p)"
                  @again="again(p)"
                />
              </div>
            </div>
            <SessionStatus :session="session" />
          </div>
          <FilesPane
            v-else-if="session.files"
            ref="filesPane"
            class="min-w-0 flex-1"
            :session="session"
            :files="session.files"
            @terminal="terminalAt"
          />
          <SnippetsPanel v-if="terminal && snippetsShown" :session="session" @close="snippetsShown = false" />
        </div>

        <div
          v-if="session.state === 'connecting'"
          class="max-h-[70%] shrink-0 overflow-y-auto border-t bg-background px-6 py-4"
          data-testid="ssh-reconnecting"
        >
          <div class="mx-auto max-w-[620px]">
            <div class="mb-3 flex items-center gap-3">
              <p class="flex-1 text-sm font-semibold">
                {{ failed ? "Still not connected" : `Connecting to ${session.name} again` }}
              </p>
              <Button v-if="failed && !asking" size="sm" @click="ssh.connect(session)">
                <RotateCcw /> Try again
              </Button>
            </div>
            <ConnectProgress
              v-model:dismissed="dismissed"
              :attempt="session.attempt"
              @answer="ssh.answer(session, $event)"
              @trust="ssh.trust(session)"
            />
          </div>
        </div>
        <div
          v-else-if="session.state === 'closed'"
          class="flex shrink-0 items-center gap-3 border-t bg-background px-5 py-3"
          role="alert"
          data-testid="ssh-lost"
        >
          <Unplug class="size-4 shrink-0 text-destructive" aria-hidden="true" />
          <p class="min-w-0 text-[13px]">
            <span class="mr-1.5 font-semibold">The connection was lost.</span>
            <span class="text-muted-foreground">{{ session.lost }}</span>
          </p>
          <Button size="sm" class="ml-2 shrink-0" @click="ssh.connect(session)"><RotateCcw /> Reconnect</Button>
          <span v-if="terminal" class="hidden shrink-0 text-xs text-muted-foreground md:block">or press Enter</span>
        </div>
      </template>
    </div>
    <PasteDialog />
  </SshPage>
</template>
