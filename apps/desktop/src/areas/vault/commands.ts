/** The passwords in the command palette. */
import { ArrowLeftRight, Copy, Puzzle, KeyRound, Link2, LockKeyhole, Plus, ShieldCheck, Sparkles } from "lucide-vue-next";
import { ref } from "vue";

import type { Command } from "@/lib/shortcuts/registry";

import { copyField, mainField } from "./actions";
import { canLock, LOCK_CHORD, lockVault } from "./activity";
import { vaultExists, type ItemSummary, type Project } from "./api";
import { pasteCipiLink } from "./cipiLink";
import { ENGINES, ENVIRONMENTS, KINDS, SECRET_KINDS } from "./kinds";
import { shortDetail } from "./lists";
import { peekVault, useVault } from "./useVault";

const GROUP = "Passwords";

/** The palette entries of the items: one to open each, and one to copy its
 *  secret, in groups of their own so none crowds out the others. Servers and
 *  databases are in the groups of their own areas. */
export function itemCommands(items: readonly ItemSummary[], projects: readonly Project[]): Command[] {
  const names = new Map(projects.map((p) => [p.id, p.name]));
  return items.flatMap((item): Command[] => {
    if (item.kind === "ssh" || item.kind === "database") return [];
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
      run: (ctx) => ctx.push(item.kind === "ssh_key" ? `/ssh/keys/${item.id}` : `${KINDS[item.kind].path}?item=${item.id}`),
    };
    const field = mainField(item.kind);
    if (!field) return [open];
    return [
      open,
      {
        ...shared,
        id: `vault-copy:${item.id}`,
        group: "Passwords: copy",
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
  const made = SECRET_KINDS.map((kind) =>
    page(`new-${kind}`, `New ${KINDS[kind].one}`, Plus, `${KINDS[kind].path}?new=${kind}`, "add create"),
  );
  const link: Command = {
    id: "vault:cipi-link",
    title: "Paste a Cipi link",
    group: GROUP,
    icon: Link2,
    keywords: "import server app ssh database credentials cipi://",
    scopes: ["main"],
    inPalette: true,
    run: pasteCipiLink,
  };
  return [
    link,
    page("items", "Passwords", KeyRound, "/vault/passwords", "vault secrets"),
    page("all", "Everything in the vault", KeyRound, "/vault", "all items"),
    page("generator", "Password generator", Sparkles, "/vault/generator", "random words"),
    page("transfer", "Import and export", ArrowLeftRight, "/vault/transfer", "backup bitwarden 1password csv"),
    page("browsers", "Passwords in the browsers", Puzzle, "/vault/browsers", "extension chrome chromium edge brave arc opera vivaldi firefox autofill fill save"),
    page("security", "Vault security", ShieldCheck, "/vault/security", "master password auto-lock"),
    ...made,
  ];
}

const exists = ref(false);
let asked = false;

/** What `make` says of the vault's items, once there is a vault: someone who
 *  never used it must not be asked for the keychain because the palette
 *  opened. */
export function whenThereIsAVault(make: () => Command[]): Command[] {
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
  if (!exists.value) return [];
  useVault();
  return make();
}

export function passwordCommands(): Command[] {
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
  const { items, projects } = peekVault();
  return [...commands, ...whenThereIsAVault(() => itemCommands(items.value, projects.value))];
}
