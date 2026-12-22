import type { Section } from "../api";

/** What the user set in a section, kept while the app runs. */
interface Visit {
  filters: Record<string, string>;
  search: string;
}

const visits = new Map<string, Visit>();
const scopes = new Map<string, Record<string, string>>();
const last = new Map<string, string>();

/** The filters a section starts with: the ones that have a choice of their own. */
export function defaultFilters(section: Section): Record<string, string> {
  return Object.fromEntries(
    section.filters.flatMap((f) => (f.default === null || f.default === undefined ? [] : [[f.name, String(f.default)]])),
  );
}

export function visitOf(account: string, section: Section): Visit {
  const key = `${account} ${section.key}`;
  let visit = visits.get(key);
  if (!visit) {
    visit = { filters: defaultFilters(section), search: "" };
    visits.set(key, visit);
  }
  return visit;
}

/** Keeps what a section was opened with, and gives a name for the address: a
 *  scope holds ids of the provider, which are of no use to read there. */
export function keepScope(scope: Record<string, string>): string {
  const text = JSON.stringify(scope);
  for (const [name, known] of scopes) if (JSON.stringify(known) === text) return name;
  const name = String(scopes.size + 1);
  scopes.set(name, scope);
  return name;
}

export const scopeOf = (name: unknown): Record<string, string> | null =>
  typeof name === "string" ? (scopes.get(name) ?? null) : null;

/** The section an account was left at. */
export const lastSection = (account: string): string | undefined => last.get(account);
export const leaveAt = (account: string, section: string): void => void last.set(account, section);
