<script setup lang="ts">
import { ArrowLeftRight, History, LockKeyhole, ShieldCheck, Star, Trash2, Vault, WandSparkles } from "lucide-vue-next";
import { computed } from "vue";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import type { NavItem } from "@/components/shell/types";
import Button from "@/components/ui/Button.vue";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

import { canLock, LOCK_CHORD, lockVault } from "./activity";
import ProjectsNav from "./components/ProjectsNav.vue";
import { KIND_ORDER, KINDS } from "./kinds";
import { sessionPath } from "./ssh/open";
import { condition, useSessions } from "./ssh/sessions";
import { useVault } from "./useVault";

const { status, open, items, trash } = useVault();
const { sessions } = useSessions();

const lockTitle = `Lock the vault (${formatChord(LOCK_CHORD, isMac())})`;
const lockable = computed(() => status.value !== null && canLock());

const lists = computed<NavItem[]>(() => [
  { to: "/vault", label: "All items", icon: Vault, count: items.value.length, exact: true },
  { to: "/vault/favourites", label: "Favourites", icon: Star, count: items.value.filter((i) => i.favorite).length },
  { to: "/vault/recent", label: "Recent", icon: History },
]);
const kinds = computed<NavItem[]>(() =>
  KIND_ORDER.map((kind) => ({
    to: KINDS[kind].path,
    label: KINDS[kind].many,
    icon: KINDS[kind].icon,
    count: items.value.filter((i) => i.kind === kind).length,
    except: kind === "ssh" ? [KINDS.ssh_key.path, sessionPath("").replace(/\/$/, "")] : undefined,
  })),
);
/** Servers open in tabs, at hand from every page of the vault. */
const connected = computed<NavItem[]>(() =>
  sessions.value.map((session) => ({
    to: sessionPath(session.key),
    label: session.name || session.address,
    dot: { "bg-live": "ok" as const, "bg-destructive": "bad" as const }[condition(session).square] ?? "idle",
  })),
);
/** A vault protected by a key in a plain file is worth a look. */
const weakKey = computed(() => status.value?.state === "open" && status.value.protection === "system" && status.value.key_store === "file");
const tools = computed<NavItem[]>(() => [
  { to: "/vault/generator", label: "Generator", icon: WandSparkles },
  { to: "/vault/transfer", label: "Import & export", icon: ArrowLeftRight },
  {
    to: "/vault/security",
    label: "Security",
    icon: ShieldCheck,
    warn: weakKey.value,
    warnTitle: "The vault's key is in a plain file",
  },
  { to: "/vault/trash", label: "Trash", icon: Trash2, count: trash.value.length },
]);
</script>

<template>
  <NavPanel title="Vault">
    <template v-if="lockable" #header-end>
      <Button
        variant="ghost"
        size="icon"
        class="-mr-2 size-8 text-muted-foreground"
        :aria-label="lockTitle"
        :title="lockTitle"
        data-testid="lock-vault"
        @click="lockVault"
        ><LockKeyhole
      /></Button>
    </template>
    <NavGroup :items="lists" />
    <NavGroup v-if="connected.length" label="Open servers" :items="connected" />
    <NavGroup label="Kinds" :items="kinds" />
    <ProjectsNav v-if="open" />
    <NavGroup label="Tools" :items="tools" />
  </NavPanel>
</template>
