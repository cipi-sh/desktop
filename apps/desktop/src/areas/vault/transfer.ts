/** What the import and export page shares with the rest of the vault. */
import { shallowRef } from "vue";

import type { ImportColumn, ImportOutcome, ImportSource } from "./api";
import { plural } from "./lists";

/** The items chosen in a list, on their way to the export form. */
const chosen = shallowRef<string[]>([]);

export function chooseForExport(ids: string[]): void {
  chosen.value = ids;
}

export function chosenForExport(): string[] {
  return chosen.value;
}

export const SOURCES: Record<ImportSource, string> = {
  cipi_backup: "Cipi backup",
  cipi_json: "Cipi export",
  cipi_csv: "Cipi export",
  one_password: "1Password",
  bitwarden: "Bitwarden",
  last_pass: "LastPass",
  chrome: "Chrome",
  safari: "Safari",
  firefox: "Firefox",
  key_pass: "KeePass",
  dashlane: "Dashlane",
  proton_pass: "Proton Pass",
  nord_pass: "NordPass",
  ssh_config: "SSH configuration",
  other_csv: "CSV file",
};

export const COLUMNS: readonly { value: ImportColumn; label: string }[] = [
  { value: "ignore", label: "Leave out" },
  { value: "name", label: "Name" },
  { value: "username", label: "Username" },
  { value: "password", label: "Password" },
  { value: "url", label: "Website" },
  { value: "totp", label: "One-time code" },
  { value: "notes", label: "Notes" },
  { value: "project", label: "Project" },
  { value: "folder", label: "Folder" },
  { value: "tags", label: "Tags" },
  { value: "favorite", label: "Favourite" },
  { value: "field", label: "A field of its own" },
  { value: "hidden_field", label: "A hidden field of its own" },
  { value: "kind", label: "Kind" },
  { value: "field_lines", label: "Fields, one per line" },
  { value: "created", label: "Created on" },
  { value: "updated", label: "Changed on" },
];

/** "38 added, 2 updated and 3 left as they were", leaving out the zeros. */
export function outcomeParts(outcome: ImportOutcome): string[] {
  const parts: [number, string][] = [
    [outcome.added, `${outcome.added} added`],
    [outcome.updated, `${outcome.updated} updated`],
    [outcome.removed, `${outcome.removed} moved to the trash`],
    [outcome.projects, plural(outcome.projects, "new project")],
    [outcome.queries, plural(outcome.queries, "saved query", "saved queries")],
    [outcome.snippets, plural(outcome.snippets, "snippet")],
    [outcome.hosts, plural(outcome.hosts, "known host")],
  ];
  return parts.filter(([count]) => count > 0).map(([, text]) => text);
}

/** `cipi-backup-2026-11-27.cipi`, for the save dialog. */
export function exportName(kind: "backup" | "passwords", extension: string, now = new Date()): string {
  const two = (n: number): string => String(n).padStart(2, "0");
  return `cipi-${kind}-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.${extension}`;
}
