import type { Listing, Scope } from "../api";

/** How long a list is taken as it was read: a provider is slow, counts the
 *  questions, and rarely changes by itself. */
export const FRESH_MS = 120_000;

interface Kept {
  at: number;
  listing: Listing;
}

const kept = new Map<string, Kept>();

const keyOf = (account: string, section: string, context: Scope): string =>
  `${account} ${section} ${JSON.stringify(Object.entries(context).sort(([a], [b]) => a.localeCompare(b)))}`;

export function keptListing(account: string, section: string, context: Scope): (Kept & { fresh: boolean }) | null {
  const found = kept.get(keyOf(account, section, context));
  return found ? { ...found, fresh: Date.now() - found.at < FRESH_MS } : null;
}

export function keepListing(account: string, section: string, context: Scope, listing: Listing): number {
  const at = Date.now();
  kept.set(keyOf(account, section, context), { at, listing });
  return at;
}

/** After a change anything of the account may be different. */
export function forgetListings(account: string): void {
  for (const key of kept.keys()) if (key.startsWith(`${account} `)) kept.delete(key);
}
