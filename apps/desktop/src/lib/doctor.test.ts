import { describe, expect, it } from "vitest";

import type { Diagnosis, DiagnosisCode, Severity } from "@/ipc/types";
import {
  defaultSelection,
  findingGroups,
  hasActionable,
  permissionCopy,
  permissionKey,
  severityChip,
  withoutPermissions,
} from "./doctor";
import type { PrivilegeItem } from "./elevation";

function d(code: DiagnosisCode, severity: Severity, title: string = code): Diagnosis {
  return { code, severity, title, detail: "", remedy: null };
}

function perm(over: Partial<PrivilegeItem>): PrivilegeItem {
  return {
    key: "trust",
    label: "Certificates of your sites",
    value: true,
    fixable: false,
    unelevatable: true,
    target: "trust",
    yes: "trusted",
    no: "not trusted",
    ...over,
  };
}

describe("findingGroups", () => {
  it("orders Problems, Warnings, Info, keeps daemon order and drops all_good", () => {
    const groups = findingGroups([
      d("php_update_available", "ok"),
      d("bin_dir_not_on_path", "warn"),
      d("fpm_pool_failed", "fail"),
      d("domain_shadowed", "warn"),
      d("all_good", "ok"),
    ]);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.finding.code)])).toEqual([
      ["Problems", ["fpm_pool_failed"]],
      ["Warnings", ["bin_dir_not_on_path", "domain_shadowed"]],
      ["Info", ["php_update_available"]],
    ]);
  });

  it.each([
    ["no findings", []],
    ["only all_good", [d("all_good", "ok")]],
  ])("is empty for %s", (_label, ds) => {
    expect(findingGroups(ds)).toEqual([]);
  });

  it("keys repeated codes by title and repeated titles by occurrence", () => {
    const keys = findingGroups([
      d("service_failed", "fail", "MySQL failed"),
      d("service_failed", "fail", "Redis failed"),
      d("service_failed", "fail", "Redis failed"),
    ]).flatMap((g) => g.items.map((i) => i.key));
    expect(keys).toEqual([
      "service_failed:MySQL failed",
      "service_failed:Redis failed",
      "service_failed:Redis failed#1",
    ]);
  });
});

describe("defaultSelection", () => {
  it.each([
    ["first problem", [d("bin_dir_not_on_path", "warn"), d("fpm_pool_failed", "fail")], "fpm_pool_failed:fpm_pool_failed"],
    ["first warning when no problem", [d("no_sites", "ok"), d("bin_dir_not_on_path", "warn")], "bin_dir_not_on_path:bin_dir_not_on_path"],
    ["nothing when only info", [d("no_sites", "ok")], null],
    ["nothing when empty", [], null],
  ])("%s", (_label, ds, expected) => {
    expect(defaultSelection(findingGroups(ds))).toBe(expected);
  });
});

describe("hasActionable and severityChip", () => {
  it.each([
    [[d("no_sites", "ok")], false],
    [[d("no_sites", "ok"), d("bin_dir_not_on_path", "warn")], true],
    [[d("fpm_pool_failed", "fail")], true],
  ])("hasActionable %#", (ds, expected) => {
    expect(hasActionable(ds)).toBe(expected);
  });

  it("labels each severity", () => {
    expect([severityChip("fail"), severityChip("warn"), severityChip("ok")]).toEqual([
      "Problem",
      "Warning",
      "Info",
    ]);
  });
});

describe("permissionCopy", () => {
  it.each([
    ["granted and revertible", perm({}), "Trusted", "Trusted", "Granted", /Revert removes it/],
    ["granted, not revertible", perm({ unelevatable: false }), "Trusted", "Trusted", "Granted", /Nothing to do/],
    ["not granted", perm({ value: false, fixable: true, unelevatable: false }), "Not trusted", "Not trusted", "Needs your password", /password/],
    ["unknown", perm({ value: null, fixable: true, unelevatable: false }), "Unknown", "Unknown", "Status unknown", /couldn't read/],
    [
      "not granted and not fixable yet",
      perm({ target: "ports", value: false, fixable: false, unelevatable: false, no: "not answering - set working ports first" }),
      "Not answering - set working ports first",
      "Not answering",
      "Not available yet",
      /can't fix/,
    ],
  ])("%s", (_label, item, summary, chip, cardTitle, body) => {
    const copy = permissionCopy(item, "test");
    expect(copy).toMatchObject({ summary, chip, cardTitle });
    expect(copy.cardBody).toMatch(body);
  });

  it.each([["trust"], ["resolver"], ["ports"]] as const)("describes %s", (target) => {
    expect(permissionCopy(perm({ target }), "test").description).not.toBe("");
  });

  it("names the configured TLD in the resolver description", () => {
    expect(permissionCopy(perm({ target: "resolver" }), "cipi").description).toBe(
      "Every .cipi name resolves to Cipi, so sites open by their domain.",
    );
  });

  it("keys permission rows by target", () => {
    expect(permissionKey("resolver")).toBe("perm:resolver");
  });
});

describe("a permission and its finding", () => {
  const finding = (code: string, severity: "fail" | "warn" | "ok", remedy: string | null = null): Diagnosis =>
    ({ code, severity, title: code, detail: "", remedy }) as unknown as Diagnosis;
  const ports = { key: "ports", label: "Ports 80 and 443", value: false, fixable: true, unelevatable: false, target: "ports", yes: "", no: "" } as PrivilegeItem;
  const fallback = finding("port_fallback", "warn", "sudo cipi-local elevate ports");
  const other = finding("bin_dir_not_on_path", "warn", "cipi-local path install");

  it("are shown once, where the Fix button is", () => {
    expect(withoutPermissions([fallback, other], [ports])).toEqual([other]);
  });

  it("keeps the finding when there is no button to stand for it", () => {
    expect(withoutPermissions([fallback], [{ ...ports, fixable: false }])).toEqual([fallback]);
    expect(withoutPermissions([fallback], [])).toEqual([fallback]);
  });

  it("opens on a failure, then on the permission, then on a warning", () => {
    const failed = finding("service_failed", "fail");
    expect(defaultSelection(findingGroups([other, failed]), [ports])).toBe("service_failed:service_failed");
    expect(defaultSelection(findingGroups([other]), [ports])).toBe("perm:ports");
    expect(defaultSelection(findingGroups([other]), [])).toBe("bin_dir_not_on_path:bin_dir_not_on_path");
    expect(defaultSelection([], [])).toBeNull();
  });
});
