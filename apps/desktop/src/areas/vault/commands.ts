/** The vault in the command palette. */
import { ArrowLeftRight, Copy, KeyRound, LockKeyhole, Plug, Plus, ShieldCheck, Sparkles } from "lucide-vue-next";
import { ref } from "vue";

import type { Command } from "@/lib/shortcuts/registry";

import { copyField, mainField } from "./actions";
import { canLock, LOCK_CHORD, lockVault } from "./activity";
import { vaultExists, type ItemSummary, type Project } from "./api";
import { ENGINES, ENVIRONMENTS, KIND_ORDER, KINDS } from "./kinds";
import { shortDetail } from "./lists";
import { sshCommands } from "./ssh/commands";
import { useVault } from "./useVault";

const GROUP = "Vault";

/** The palette entries of the items: one to open each, and one to connect or
 *  to copy its secret, in groups of their own so none crowds out the others.
 *  Connecting to a server is said with the rest of SSH. */
export function itemCommands(items: readonly ItemSummary[], projects: readonly Project[]): Command[] {
  const names = new Map(projects.map((p) => [p.id, p.name]));
  return items.flatMap((item): Command[] => {
    const project = item.project_id ? names.get(item.project_id) : undefined;
    const shared = {
      group: GROUP,
      scopes: ["main" as const],
      inPalette: true,
      onSearch: true,
      detail: [shortDetail(item), project].filter(Boolean).join(" · "),
      keywords: [
        KINDS[item.kind].one,
        item.url,
        item.folder,
        item.engine && ENGINES[item.engine],
        ENVIRONMENTS[item.environment],
        ...item.tags,
      ]
        .filter(Boolean)
        .join(" "),
    };
    const open: Command = {
      ...shared,
      id: `vault-open:${item.id}`,
      title: item.name,
      icon: KINDS[item.kind].icon,
      run: (ctx) => ctx.push(`/vault?item=${item.id}`),
    };
    if (item.kind === "ssh") return [open];
    if (item.kind === "database") {
      const connect: Command = {
        ...shared,
        id: `vault-connect:${item.id}`,
        title: `Connect to ${item.name}`,
        group: "Vault: connect",
        icon: Plug,
        run: (ctx) => ctx.push(`/vault/databases/${item.id}`),
      };
      return [open, connect];
    }
    const field = mainField(item.kind);
    if (!field) return [open];
    return [
      open,
      {
        ...shared,
        id: `vault-copy:${item.id}`,
        group: "Vault: copy",
        title: `Copy ${field.label.toLowerCase()} of ${item.name}`,
        icon: Copy,
        run: () => void copyField(item.id, field.key, field.label),
      },
    ];
  });
}

function pageCommands(): Command[] {
  const page = (id: string, title: string, icon: Command["icon"], path: string, keywords = ""): Command => ({
    id: `vault:${id}`,
    title,
    group: GROUP,
    icon,
    keywords,
    scopes: ["main"],
    inPalette: true,
    run: (ctx) => ctx.push(path),
  });
  const made = KIND_ORDER.map((kind) =>
    page(`new-${kind}`, `New ${KINDS[kind].one}`, Plus, `/vault?new=${kind}`, "add create"),
  );
  return [
    page("items", "All items", KeyRound, "/vault", "passwords"),
    page("generator", "Password generator", Sparkles, "/vault/generator", "random words"),
    page("transfer", "Import and export", ArrowLeftRight, "/vault/transfer", "backup bitwarden 1password csv"),
    page("security", "Vault security", ShieldCheck, "/vault/security", "master password auto-lock"),
    ...made,
  ];
}

const exists = ref(false);
let asked = false;

/** Reads the vault only if there is one: someone who never used it must not be
 *  asked for the keychain because the palette opened. */
export function vaultCommands(): Command[] {
  if (!asked) {
    asked = true;
    vaultExists()
      .then((found) => {
        exists.value = found;
        asked = found;
      })
      .catch(() => {
        asked = false;
      });
  }
  const commands = pageCommands();
  if (canLock()) {
    commands.push({
      id: "vault:lock",
      title: "Lock the vault",
      group: GROUP,
      icon: LockKeyhole,
      chord: LOCK_CHORD,
      scopes: ["main"],
      inPalette: true,
      run: () => void lockVault(),
    });
  }
  if (!exists.value) return commands;
  const { items, projects } = useVault();
  return [...commands, ...itemCommands(items.value, projects.value), ...sshCommands()];
}
