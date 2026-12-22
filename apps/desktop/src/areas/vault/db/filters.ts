import type { Column, Filter, Kind, Op } from "./api";

export const OPS: { value: Op; label: string }[] = [
  { value: "is", label: "is" },
  { value: "is_not", label: "is not" },
  { value: "contains", label: "contains" },
  { value: "not_contains", label: "does not contain" },
  { value: "starts", label: "starts with" },
  { value: "ends", label: "ends with" },
  { value: "less", label: "less than" },
  { value: "at_most", label: "at most" },
  { value: "more", label: "more than" },
  { value: "at_least", label: "at least" },
  { value: "in", label: "is one of" },
  { value: "not_in", label: "is none of" },
  { value: "null", label: "is NULL" },
  { value: "not_null", label: "is not NULL" },
  { value: "empty", label: "is empty" },
  { value: "not_empty", label: "is not empty" },
];

const BARE = new Set<Op>(["null", "not_null", "empty", "not_empty"]);
export const needsValue = (op: Op): boolean => !BARE.has(op);

/** What one usually looks for in a column of this kind. */
export const usualOp = (kind: Kind): Op => (kind === "text" || kind === "json" ? "contains" : kind === "time" ? "at_least" : "is");

export function valueHint(op: Op, kind: Kind): string {
  if (op === "in" || op === "not_in") return "a, b, c";
  if (kind === "time") return "2026-11-27";
  if (kind === "bool") return "true";
  return "Value";
}

/** The filters that say something: one without its value is still being
 *  written. An empty value is a value for `is`. */
export function complete(filters: Filter[], columns: readonly Column[]): Filter[] {
  const names = new Set(columns.map((c) => c.name));
  return filters.filter(
    (f) => names.has(f.column) && (!needsValue(f.op) || f.value !== "" || f.op === "is" || f.op === "is_not"),
  );
}
