import type { Diagnosis, ElevateTarget, Severity } from "@/ipc/types";
import { t } from "@/i18n";
import { type PrivilegeItem, privilegeStatus } from "@/lib/elevation";

/** Pure derivations for the Doctor screen. No I/O. */

/** A finding with its stable selection key. */
export interface FindingItem {
  key: string;
  finding: Diagnosis;
}

/** One list group: Problems (fail), Warnings (warn) or Info (ok). */
export interface FindingGroup {
  severity: Severity;
  label: string;
  items: FindingItem[];
}

const GROUP_ORDER: readonly Severity[] = ["fail", "warn", "ok"];

function groupLabel(severity: Severity): string {
  switch (severity) {
    case "fail":
      return t("doctor.groups.problems");
    case "warn":
      return t("doctor.groups.warnings");
    case "ok":
      return t("doctor.groups.info");
  }
}

/**
 * Groups the daemon's findings by severity, keeping daemon order within a group.
 * The synthetic `all_good` finding is dropped (the all-clear state replaces it)
 * and empty groups are left out. Keys are `code:title`, since codes repeat (one
 * `service_failed` per service); a repeated title gets a `#n` suffix.
 */
export function findingGroups(ds: readonly Diagnosis[]): FindingGroup[] {
  const seen = new Map<string, number>();
  const keyed = ds
    .filter((d) => d.code !== "all_good")
    .map((finding) => {
      const base = `${finding.code}:${finding.title}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      return { key: n === 0 ? base : `${base}#${n}`, finding };
    });
  return GROUP_ORDER.map((severity) => ({
    severity,
    label: groupLabel(severity),
    items: keyed.filter((i) => i.finding.severity === severity),
  })).filter((g) => g.items.length > 0);
}

/** The inspector chip for a finding's severity. */
export function severityChip(severity: Severity): string {
  switch (severity) {
    case "fail":
      return t("doctor.severity.fail");
    case "warn":
      return t("doctor.severity.warn");
    case "ok":
      return t("doctor.severity.ok");
  }
}

/** Whether any finding is a warning or failure, which is when Run safe fixes applies. */
export function hasActionable(ds: readonly Diagnosis[]): boolean {
  return ds.some((d) => d.severity === "warn" || d.severity === "fail");
}

/** The command that grants a permission, for who prefers a terminal. */
export function elevateCommand(target: ElevateTarget): string {
  return `sudo cipi-local elevate ${target}`;
}

/**
 * The findings that a system permission does not already show. The daemon also
 * reports a missing permission as a warning whose remedy is to grant it: said
 * once is enough, where the button that fixes it is.
 */
export function withoutPermissions(ds: readonly Diagnosis[], items: readonly PrivilegeItem[]): Diagnosis[] {
  const shown = new Set(items.filter((i) => i.fixable).map((i) => elevateCommand(i.target)));
  return ds.filter((d) => !d.remedy || !shown.has(d.remedy));
}

/** What to open on: the first problem, else what waits for the password, else
 *  the first warning, else `null` so the all-clear state shows. */
export function defaultSelection(groups: readonly FindingGroup[], items: readonly PrivilegeItem[] = []): string | null {
  const first = (severity: Severity) => groups.find((g) => g.severity === severity)?.items[0]?.key;
  const waiting = items.find((i) => i.fixable);
  return first("fail") ?? (waiting ? permissionKey(waiting.target) : undefined) ?? first("warn") ?? null;
}

/** The list and selection key of a system permission row. */
export function permissionKey(target: ElevateTarget): string {
  return `perm:${target}`;
}

/** Copy for a system permission's row and inspector. */
export interface PermissionCopy {
  /** Row subtitle, e.g. "Not trusted". */
  summary: string;
  /** Inspector chip, the summary up to any " - " explanation. */
  chip: string;
  description: string;
  cardTitle: string;
  cardBody: string;
}

function description(target: ElevateTarget, tld: string): string {
  switch (target) {
    case "trust":
      return t("doctor.permission.description.trust", { tld });
    case "resolver":
      return t("doctor.permission.description.resolver", { tld });
    case "ports":
      return t("doctor.permission.description.ports");
  }
}

function card(item: PrivilegeItem): { cardTitle: string; cardBody: string } {
  if (item.value === true) {
    return {
      cardTitle: t("doctor.permission.granted.title"),
      cardBody: item.unelevatable
        ? t("doctor.permission.granted.bodyManaged")
        : t("doctor.permission.granted.body"),
    };
  }
  if (item.value === null) {
    return {
      cardTitle: t("doctor.permission.unknown.title"),
      cardBody: t("doctor.permission.unknown.body"),
    };
  }
  if (!item.fixable) {
    return {
      cardTitle: t("doctor.permission.unavailable.title"),
      cardBody: t("doctor.permission.unavailable.body"),
    };
  }
  return {
    cardTitle: t("doctor.permission.needsPassword.title"),
    cardBody: t("doctor.permission.needsPassword.body"),
  };
}

/** The row subtitle, chip, description and status card for a system permission. */
export function permissionCopy(item: PrivilegeItem, tld: string): PermissionCopy {
  const status = privilegeStatus(item);
  const summary = status.charAt(0).toUpperCase() + status.slice(1);
  return {
    summary,
    chip: summary.split(" - ")[0] ?? summary,
    description: description(item.target, tld),
    ...card(item),
  };
}
