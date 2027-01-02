<script setup lang="ts">
import { LockKeyhole } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

import { canLock, LOCK_CHORD, lockVault } from "../activity";
import { useVault } from "../useVault";

/** Locks the vault. It keeps the passwords, and the servers and databases too,
 *  so each of the three sidebars has it. */
const { status } = useVault();
const title = `Lock the vault (${formatChord(LOCK_CHORD, isMac())})`;
const lockable = computed(() => status.value !== null && canLock());
</script>

<template>
  <Button
    v-if="lockable"
    variant="ghost"
    size="icon"
    class="size-8 text-muted-foreground"
    :aria-label="title"
    :title="title"
    data-testid="lock-vault"
    @click="lockVault"
    ><LockKeyhole
  /></Button>
</template>
