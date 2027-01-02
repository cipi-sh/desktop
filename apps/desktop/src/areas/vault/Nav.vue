<script setup lang="ts">
import { ArrowLeftRight, Puzzle, History, ShieldCheck, Star, Trash2, Vault, WandSparkles } from "lucide-vue-next";
import { computed } from "vue";

import NavGroup from "@/components/shell/NavGroup.vue";
import NavPanel from "@/components/shell/NavPanel.vue";
import type { NavItem } from "@/components/shell/types";

import LockButton from "./components/LockButton.vue";
import ProjectsNav from "./components/ProjectsNav.vue";
import { KINDS, SECRET_KINDS } from "./kinds";
import { useVault } from "./useVault";

/** The secrets by kind, then the projects, which gather everything the vault
 *  has about one: its servers and databases too. */
const { status, open, items, trash } = useVault();

const secret = computed(() => items.value.filter((i) => SECRET_KINDS.includes(i.kind)));
const kinds = computed<NavItem[]>(() =>
  SECRET_KINDS.map((kind) => ({
    to: KINDS[kind].path,
    label: KINDS[kind].many,
    icon: KINDS[kind].icon,
    count: items.value.filter((i) => i.kind === kind).length,
  })),
);
const lists = computed<NavItem[]>(() => [
  { to: "/vault/favourites", label: "Favourites", icon: Star, count: secret.value.filter((i) => i.favorite).length },
  { to: "/vault/recent", label: "Used last", icon: History },
]);
const everything = computed<NavItem[]>(() => [
  { to: "/vault", label: "Everything", icon: Vault, count: items.value.length, exact: true },
]);
/** A vault protected by a key in a plain file is worth a look. */
const weakKey = computed(() => status.value?.state === "open" && status.value.protection === "system" && status.value.key_store === "file");
const tools = computed<NavItem[]>(() => [
  { to: "/vault/generator", label: "Generator", icon: WandSparkles },
  { to: "/vault/browsers", label: "In the browsers", icon: Puzzle },
  { to: "/vault/transfer", label: "Import & export", icon: ArrowLeftRight },
  {
    to: "/vault/security",
    label: "Lock & security",
    icon: ShieldCheck,
    warn: weakKey.value,
    warnTitle: "The vault's key is in a plain file",
  },
  { to: "/vault/trash", label: "Trash", icon: Trash2, count: trash.value.length },
]);
</script>

<template>
  <NavPanel title="Passwords">
    <template #header-end><span class="-mr-2 flex"><LockButton /></span></template>
    <NavGroup :items="kinds" />
    <NavGroup :items="lists" />
    <ProjectsNav v-if="open" />
    <NavGroup v-if="open" label="The whole vault" :items="everything" />
    <NavGroup label="Tools" :items="tools" />
  </NavPanel>
</template>
