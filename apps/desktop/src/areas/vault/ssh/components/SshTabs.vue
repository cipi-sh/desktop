<script setup lang="ts">
import { FolderTree, Plus, X } from "lucide-vue-next";
import { computed, onMounted, onUnmounted, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";

import { cn } from "@/lib/utils";

import { sessionPath } from "../open";
import { condition, useSessions, type Session } from "../sessions";
import EnvironmentMark from "./EnvironmentMark.vue";

/** The pages of the SSH part, then a tab for each open server. */
const route = useRoute();
const router = useRouter();
const { sessions, close } = useSessions();

const PAGES = [
  { path: "/vault/ssh", name: "vault-ssh", label: "Connections" },
  { path: "/vault/ssh/keys", name: "vault-ssh-keys", label: "Keys" },
  { path: "/vault/ssh/known-hosts", name: "vault-ssh-hosts", label: "Known hosts" },
];
const current = computed(() => (route.name === "vault-ssh-session" ? String(route.params.key) : null));

function neighbour(session: Session): string {
  const at = sessions.value.findIndex((s) => s.key === session.key);
  const next = sessions.value[at + 1] ?? sessions.value[at - 1];
  return next ? sessionPath(next.key) : "/vault/ssh";
}
function shut(session: Session): void {
  const next = neighbour(session);
  const here = current.value === session.key;
  close(session);
  if (here) void router.replace(next);
}

/** A tab can also close by itself, when its shell ends. */
watch(
  () => sessions.value.map((s) => s.key),
  (keys, before) => {
    if (!current.value || keys.includes(current.value)) return;
    const at = before.indexOf(current.value);
    const next = keys[Math.min(at, keys.length - 1)];
    void router.replace(next ? sessionPath(next) : "/vault/ssh");
  },
);

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== "Tab" || !event.ctrlKey || event.metaKey || event.altKey || sessions.value.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  const keys = sessions.value.map((s) => s.key);
  const at = keys.indexOf(current.value ?? "");
  const step = event.shiftKey ? -1 : 1;
  const next = at < 0 ? (step > 0 ? 0 : keys.length - 1) : (at + step + keys.length) % keys.length;
  void router.push(sessionPath(keys[next]));
}
onMounted(() => globalThis.addEventListener("keydown", onKeydown, { capture: true }));
onUnmounted(() => globalThis.removeEventListener("keydown", onKeydown, { capture: true }));
</script>

<template>
  <div class="flex h-10 shrink-0 items-stretch border-b bg-card" data-testid="ssh-tabs">
    <nav class="flex shrink-0 items-stretch pl-4" aria-label="SSH">
      <RouterLink
        v-for="p in PAGES"
        :key="p.path"
        :to="p.path"
        :aria-current="route.name === p.name ? 'page' : undefined"
        :class="
          cn(
            'relative flex items-center px-2.5 text-[13px] transition-colors',
            route.name === p.name
              ? 'font-semibold text-foreground after:absolute after:inset-x-2.5 after:-bottom-px after:h-0.5 after:bg-live'
              : 'text-muted-foreground hover:text-foreground',
          )
        "
      >
        {{ p.label }}
      </RouterLink>
    </nav>
    <div v-if="sessions.length" class="ml-3 flex min-w-0 flex-1 items-stretch overflow-x-auto border-l [scrollbar-width:none]">
      <div
        v-for="s in sessions"
        :key="s.key"
        :data-session="s.key"
        :class="
          cn(
            'group/tab relative flex min-w-[132px] max-w-[220px] flex-1 items-center border-r',
            current === s.key ? 'bg-background' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
          )
        "
        @mousedown.middle.prevent="shut(s)"
      >
        <span
          v-if="current === s.key"
          :class="cn('absolute inset-x-0 top-0 h-0.5', s.environment === 'production' ? 'bg-destructive' : 'bg-live')"
          aria-hidden="true"
        />
        <RouterLink
          :to="sessionPath(s.key)"
          :title="`${s.address}. ${condition(s).word}`"
          :aria-current="current === s.key ? 'page' : undefined"
          class="flex h-full min-w-0 flex-1 items-center gap-2 pl-3 text-[13px]"
        >
          <span :class="cn('size-2 shrink-0', condition(s).square)" aria-hidden="true" />
          <FolderTree v-if="s.view === 'files'" class="size-3.5 shrink-0" aria-label="Files" />
          <span :class="cn('truncate', current === s.key && 'font-semibold')">{{ s.name }}</span>
          <EnvironmentMark v-if="s.environment === 'production'" :environment="s.environment" square class="sr-only" />
        </RouterLink>
        <button
          type="button"
          :class="
            cn(
              'mx-1 grid size-6 shrink-0 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:opacity-100',
              current === s.key ? '' : 'opacity-0 group-hover/tab:opacity-100',
            )
          "
          :aria-label="`Disconnect from ${s.name}`"
          title="Disconnect"
          @click="shut(s)"
        >
          <X class="size-3.5" />
        </button>
      </div>
      <RouterLink
        v-if="current"
        to="/vault/ssh"
        class="grid w-10 shrink-0 place-items-center text-muted-foreground hover:bg-accent/50 hover:text-foreground"
        aria-label="Open another server"
        title="Open another server"
      >
        <Plus class="size-4" />
      </RouterLink>
    </div>
  </div>
</template>
