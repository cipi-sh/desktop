import { toBase64, toHex } from "./encode";

/** Things that must not be guessed: all of it from the generator of the
 *  system. */
export const random = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

export const appKey = (): string => `base64:${toBase64(random(32))}`;

function uuid(raw: Uint8Array, version: number): string {
  raw[6] = (raw[6]! & 0x0f) | (version << 4);
  raw[8] = (raw[8]! & 0x3f) | 0x80;
  return toHex(raw).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

export const uuid4 = (): string => uuid(random(16), 4);

/** It starts with the time, so a column of them stays in order: what Laravel's
 *  `HasUuids` makes. */
export function uuid7(now = Date.now()): string {
  const raw = random(16);
  for (let i = 0; i < 6; i++) raw[i] = Math.floor(now / 2 ** (8 * (5 - i))) % 256;
  return uuid(raw, 7);
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function ulid(now = Date.now()): string {
  let time = "";
  for (let left = now, i = 0; i < 10; i++, left = Math.floor(left / 32)) time = CROCKFORD[left % 32]! + time;
  return time + [...random(16)].map((b) => CROCKFORD[b % 32]).join("");
}

/** When a UUID 7 or a ULID was made, or nothing when it does not say. */
export function madeAt(id: string): Date | null {
  const text = id.trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) return new Date(parseInt(text.replace("-", "").slice(0, 12), 16));
  if (/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(text)) return new Date([...text.slice(0, 10).toUpperCase()].reduce((sum, c) => sum * 32 + CROCKFORD.indexOf(c), 0));
  return null;
}

/** The version of a UUID, or nothing when it is not one. */
export function versionOf(id: string): number | null {
  const found = /^[0-9a-f]{8}-[0-9a-f]{4}-([1-8])[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.exec(id.trim())?.[1];
  return found ? Number(found) : null;
}

const LETTERS = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SIGNS = "!#%&()*+,-./:;<=>?@[]^_{|}~";

/** One of `letters`, each as likely as the others. */
function pick(letters: string): string {
  const most = 256 - (256 % letters.length);
  for (;;) {
    const [byte] = random(1);
    if (byte! < most) return letters[byte! % letters.length]!;
  }
}

/** A password without the characters that look alike, with at least one of each
 *  kind. */
export function password(length: number, signs: boolean): string {
  const kinds = signs ? [LETTERS, DIGITS, SIGNS] : [LETTERS, DIGITS];
  for (;;) {
    const made = Array.from({ length }, () => pick(kinds.join(""))).join("");
    if (length < kinds.length || kinds.every((kind) => [...made].some((c) => kind.includes(c)))) return made;
  }
}

export const secretHex = (bytes: number): string => toHex(random(bytes));
export const secretUrl = (bytes: number): string => toBase64(random(bytes), true);
