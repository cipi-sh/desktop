/** `{{name}}` in an address, a header or a body. */
import type { Collection, Environment, Variable } from "./model";

const USE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Values made anew at each use, as Postman calls them. */
const MADE: Record<string, { hint: string; make: () => string }> = {
  $guid: { hint: "A new UUID", make: () => crypto.randomUUID() },
  $randomUUID: { hint: "A new UUID", make: () => crypto.randomUUID() },
  $timestamp: { hint: "Seconds since 1970", make: () => String(Math.floor(Date.now() / 1000)) },
  $isoTimestamp: { hint: "Now, as 2026-11-27T10:03:20.000Z", make: () => new Date().toISOString() },
  $randomInt: { hint: "A number up to 1000", make: () => String(Math.floor(Math.random() * 1001)) },
  $randomEmail: { hint: "A made-up address", make: () => `${word()}.${word()}@example.com` },
  $randomFirstName: { hint: "A made-up name", make: () => one(NAMES) },
  $randomLastName: { hint: "A made-up surname", make: () => one(SURNAMES) },
  $randomFullName: { hint: "A made-up name", make: () => `${one(NAMES)} ${one(SURNAMES)}` },
  $randomWord: { hint: "A word", make: () => word() },
  $randomBoolean: { hint: "true or false", make: () => String(Math.random() < 0.5) },
};
const NAMES = ["Ada", "Bruno", "Chiara", "Dario", "Elena", "Farah", "Greta", "Hugo", "Irene", "Jonas"];
const SURNAMES = ["Alvarez", "Bianchi", "Costa", "Dubois", "Eriksen", "Ferri", "Galli", "Hansen", "Ito", "Jansen"];
const WORDS = ["amber", "birch", "cedar", "delta", "ember", "fjord", "grove", "harbor", "indigo", "juniper"];
const one = (list: string[]): string => list[Math.floor(Math.random() * list.length)] ?? "";
const word = (): string => one(WORDS);

export interface Known {
  name: string;
  value: string;
  secret: boolean;
  /** Whose it is, for the hint beside it. */
  from: string;
}
export interface Scope {
  known: Map<string, Known>;
}

/** The environment in use wins over the collection. */
export function scopeOf(collection: Collection | null, environment: Environment | null): Scope {
  const known = new Map<string, Known>();
  const add = (list: readonly Variable[], from: string): void => list.forEach((v) => v.name && known.set(v.name, { name: v.name, value: v.value, secret: v.secret, from }));
  if (collection) add(collection.variables, collection.name);
  if (environment) add(environment.variables, environment.name);
  return { known };
}

export const isMade = (name: string): boolean => name in MADE;
export const MADE_NAMES = Object.entries(MADE).map(([name, { hint }]) => ({ name, hint }));

/** Puts the values in. A value can use other variables; one that is not known
 *  stays as it was written, and is added to `missing`. */
export function fill(text: string, scope: Scope, missing?: Set<string>, depth = 0): string {
  return text.replace(USE, (whole, name: string) => {
    const made = MADE[name];
    if (made) return made.make();
    const known = scope.known.get(name);
    if (!known || known.value === "") {
      missing?.add(name);
      return known ? "" : whole;
    }
    return depth < 8 ? fill(known.value, scope, missing, depth + 1) : known.value;
  });
}

/** The same for JSON: a value inside quotes cannot end them. */
export function fillJson(text: string, scope: Scope, missing?: Set<string>): string {
  let out = "";
  let inside = false;
  let from = 0;
  const upTo = (end: number): void => {
    for (let i = from; i < end; i++) {
      if (text[i] === "\\" && inside) i++;
      else if (text[i] === '"') inside = !inside;
    }
    out += text.slice(from, end);
  };
  for (const use of text.matchAll(USE)) {
    upTo(use.index);
    const value = fill(use[0], scope, missing);
    out += inside ? JSON.stringify(value).slice(1, -1) : value;
    from = use.index + use[0].length;
  }
  return out + text.slice(from);
}

export const usedIn = (text: string): string[] => [...text.matchAll(USE)].map((m) => m[1] ?? "");
