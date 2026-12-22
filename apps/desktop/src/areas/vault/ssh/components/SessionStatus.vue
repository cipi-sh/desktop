<script setup lang="ts">
import { computed } from "vue";

import { cn } from "@/lib/utils";

import { focusedPane, type Session } from "../sessions";
import { useSsh } from "../useSsh";

/** The line under a terminal: where it is, and in red when it is production. */
const props = defineProps<{ session: Session }>();

const ssh = useSsh();
const production = computed(() => props.session.environment === "production");
const pane = computed(() => focusedPane(props.session));
const via = computed(() => {
  const jump = ssh.connection(ssh.connection(props.session.itemId)?.jump_id ?? null);
  return jump?.name;
});
</script>

<template>
  <div
    :class="
      cn(
        'flex h-7 shrink-0 items-center gap-4 px-3 font-mono text-[11px]',
        production ? 'bg-[#b3261b] text-white' : 'border-t border-white/10 bg-terminal text-terminal-foreground/75',
      )
    "
    data-testid="ssh-status"
  >
    <span v-if="production" class="font-sans text-xs font-bold">Production</span>
    <span v-else-if="session.environment !== 'none'" class="font-sans text-xs font-semibold capitalize">
      {{ session.environment }}
    </span>
    <span class="selectable truncate">{{ session.address }}</span>
    <span v-if="via" class="shrink-0 truncate">via {{ via }}</span>
    <span v-if="pane?.state.title" class="min-w-0 truncate opacity-80">{{ pane.state.title }}</span>
    <span v-if="pane" class="tnum ml-auto shrink-0">{{ pane.state.columns }} x {{ pane.state.rows }}</span>
  </div>
</template>
