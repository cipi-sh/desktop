const ORDER = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Alphabetical order as a person reads it: no difference between upper and
 *  lower case, and "shop2" before "shop10". */
export function byWords(a: string, b: string): number {
  return ORDER.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** The same, for what has a name. */
export function byName(a: { name: string }, b: { name: string }): number {
  return byWords(a.name, b.name);
}
