import { Database, KeyRound, SquareTerminal } from "lucide-vue-next";
import { computed } from "vue";

import type { Area, AreaSignal } from "@/areas/types";

import { watchActivity } from "./activity";
import { passwordCommands, whenThereIsAVault } from "./commands";
import { databaseCommands } from "./db/commands";
import DatabasesNav from "./db/Nav.vue";
import { databaseRoutes, formerDatabaseRoutes } from "./db/routes";
import { openWorkspaces } from "./db/workspace";
import Nav from "./Nav.vue";
import { routes } from "./routes";
import { sshCommands, sshPages } from "./ssh/commands";
import SshNav from "./ssh/Nav.vue";
import { formerSshRoutes, sshRoutes } from "./ssh/routes";
import { useSessions } from "./ssh/sessions";

const many = (count: number, one: string, more: string): AreaSignal | null =>
  count ? { tone: "count", count, title: `${count} ${count === 1 ? one : more}` } : null;

/** Servers, databases and passwords are three tools over one encrypted vault:
 *  each is at hand in the rail, and unlocking one unlocks the others. */
export const sshArea: Area = {
  id: "ssh",
  label: "SSH",
  icon: SquareTerminal,
  home: "/ssh",
  hint: "Terminals and files of your servers",
  routes: [...sshRoutes, ...formerSshRoutes],
  nav: SshNav,
  commands: () => [...sshPages(), ...whenThereIsAVault(sshCommands)],
  useSignal: () => {
    const { openCount } = useSessions();
    return computed(() => many(openCount.value, "server connected", "servers connected"));
  },
};

export const databasesArea: Area = {
  id: "databases",
  label: "Databases",
  icon: Database,
  home: "/databases",
  hint: "Tables, queries and copies of your databases",
  routes: [...databaseRoutes, ...formerDatabaseRoutes],
  nav: DatabasesNav,
  commands: databaseCommands,
  useSignal: () =>
    computed(() => many(openWorkspaces.value.filter((w) => w.state === "open").length, "database open", "databases open")),
};

export const passwordsArea: Area = {
  id: "vault",
  label: "Passwords",
  icon: KeyRound,
  home: "/vault/passwords",
  hint: "Passwords, tokens and notes, encrypted on this computer",
  routes,
  nav: Nav,
  commands: passwordCommands,
  /** No news of its own. It counts what the user does, to lock in time. */
  useSignal: () => {
    watchActivity();
    return computed(() => null);
  },
};
