import { toHex, utf8 } from "./encode";

/**
 * The hashes people compare. They are written out here instead of using
 * `crypto.subtle`: that one has no MD5, and only exists where the web view takes
 * the app's own address for a safe one.
 */
export type Hash = "md5" | "sha1" | "sha256" | "sha512" | "crc32";

export const HASHES: readonly { value: Hash; label: string }[] = [
  { value: "md5", label: "MD5" },
  { value: "sha1", label: "SHA-1" },
  { value: "sha256", label: "SHA-256" },
  { value: "sha512", label: "SHA-512" },
  { value: "crc32", label: "CRC-32" },
];

const BLOCK: Record<Exclude<Hash, "crc32">, number> = { md5: 64, sha1: 64, sha256: 64, sha512: 128 };

export function digest(hash: Hash, raw: Uint8Array): Uint8Array {
  switch (hash) {
    case "md5":
      return md5(raw);
    case "sha1":
      return sha1(raw);
    case "sha256":
      return sha256(raw);
    case "sha512":
      return sha512(raw);
    case "crc32":
      return crc32(raw);
  }
}

export const hash = (what: Hash, text: string): string => toHex(digest(what, utf8(text)));

export function hmac(what: Exclude<Hash, "crc32">, key: Uint8Array, message: Uint8Array): Uint8Array {
  const block = BLOCK[what];
  const short = key.length > block ? digest(what, key) : key;
  const pad = (byte: number): Uint8Array => Uint8Array.from({ length: block }, (_, i) => (short[i] ?? 0) ^ byte);
  return digest(what, join(pad(0x5c), digest(what, join(pad(0x36), message))));
}

function join(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** The message, a 1 bit, zeros, and its length in bits at the end. */
function padded(raw: Uint8Array, block: 64 | 128, little: boolean): DataView {
  const lengthSize = block / 8;
  const size = Math.ceil((raw.length + 1 + lengthSize) / block) * block;
  const out = new Uint8Array(size);
  out.set(raw);
  out[raw.length] = 0x80;
  const view = new DataView(out.buffer);
  const bits = BigInt(raw.length) * 8n;
  view.setBigUint64(size - 8, bits, little);
  return view;
}

const left = (x: number, n: number): number => (x << n) | (x >>> (32 - n));
const right = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

function words(values: ArrayLike<number>, little = false): Uint8Array {
  const view = new DataView(new ArrayBuffer(values.length * 4));
  for (let i = 0; i < values.length; i++) view.setUint32(i * 4, values[i]! >>> 0, little);
  return new Uint8Array(view.buffer);
}

const MD5_TURNS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_SINES = Uint32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));

function md5(raw: Uint8Array): Uint8Array {
  const view = padded(raw, 64, true);
  const state = Uint32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476);
  for (let at = 0; at < view.byteLength; at += 64) {
    let [a, b, c, d] = state as unknown as [number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const part = i >> 4;
      const mix = part === 0 ? (b & c) | (~b & d) : part === 1 ? (d & b) | (~d & c) : part === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const word = [i, 5 * i + 1, 3 * i + 5, 7 * i][part]! % 16;
      const sum = (a + mix + MD5_SINES[i]! + view.getUint32(at + word * 4, true)) | 0;
      [a, d, c, b] = [d, c, b, (b + left(sum, MD5_TURNS[part * 4 + (i % 4)]!)) | 0];
    }
    for (const [i, v] of [a, b, c, d].entries()) state[i]! += v;
  }
  return words(state, true);
}

function sha1(raw: Uint8Array): Uint8Array {
  const view = padded(raw, 64, false);
  const state = Uint32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0);
  const w = new Int32Array(80);
  for (let at = 0; at < view.byteLength; at += 64) {
    for (let i = 0; i < 80; i++) w[i] = i < 16 ? view.getInt32(at + i * 4) : left(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1);
    let [a, b, c, d, e] = state as unknown as [number, number, number, number, number];
    for (let i = 0; i < 80; i++) {
      const [mix, add] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      [a, b, c, d, e] = [(left(a, 5) + mix + e + add + w[i]!) | 0, a, left(b, 30), c, d];
    }
    for (const [i, v] of [a, b, c, d, e].entries()) state[i]! += v;
  }
  return words(state);
}

/** The first 64 bits of the fractional part of the roots of the first primes:
 *  where the constants of SHA-2 come from. */
const PRIMES = ((): bigint[] => {
  const out: bigint[] = [];
  for (let n = 2; out.length < 80; n++) if (out.every((p) => n % Number(p))) out.push(BigInt(n));
  return out;
})();

function root(value: bigint, degree: 2n | 3n): bigint {
  let low = 0n;
  let high = 1n << (value.toString(2).length / Number(degree) + 1 > 0 ? BigInt(Math.ceil(value.toString(2).length / Number(degree)) + 1) : 1n);
  while (low < high) {
    const middle = (low + high + 1n) >> 1n;
    if (middle ** degree <= value) low = middle;
    else high = middle - 1n;
  }
  return low;
}
const M64 = (1n << 64n) - 1n;
const CUBES = PRIMES.map((p) => root(p << 192n, 3n) & M64);
const SQUARES = PRIMES.slice(0, 8).map((p) => root(p << 128n, 2n) & M64);
const CUBES_32 = Int32Array.from(CUBES.slice(0, 64), (k) => Number(k >> 32n) | 0);

function sha256(raw: Uint8Array): Uint8Array {
  const view = padded(raw, 64, false);
  const state = Uint32Array.from(SQUARES, (s) => Number(s >> 32n));
  const w = new Int32Array(64);
  for (let at = 0; at < view.byteLength; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = view.getInt32(at + i * 4);
      else {
        const [x, y] = [w[i - 15]!, w[i - 2]!];
        w[i] = (w[i - 16]! + (right(x, 7) ^ right(x, 18) ^ (x >>> 3)) + w[i - 7]! + (right(y, 17) ^ right(y, 19) ^ (y >>> 10))) | 0;
      }
    }
    let [a, b, c, d, e, f, g, h] = state as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const one = (h + (right(e, 6) ^ right(e, 11) ^ right(e, 25)) + ((e & f) ^ (~e & g)) + CUBES_32[i]! + w[i]!) | 0;
      const two = ((right(a, 2) ^ right(a, 13) ^ right(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [a, b, c, d, e, f, g, h] = [(one + two) | 0, a, b, c, (d + one) | 0, e, f, g];
    }
    for (const [i, v] of [a, b, c, d, e, f, g, h].entries()) state[i]! += v;
  }
  return words(state);
}

const right64 = (x: bigint, n: bigint): bigint => ((x >> n) | (x << (64n - n))) & M64;

function sha512(raw: Uint8Array): Uint8Array {
  const view = padded(raw, 128, false);
  const state = [...SQUARES];
  const w: bigint[] = [];
  for (let at = 0; at < view.byteLength; at += 128) {
    for (let i = 0; i < 80; i++) {
      if (i < 16) w[i] = view.getBigUint64(at + i * 8);
      else {
        const [x, y] = [w[i - 15]!, w[i - 2]!];
        w[i] = (w[i - 16]! + (right64(x, 1n) ^ right64(x, 8n) ^ (x >> 7n)) + w[i - 7]! + (right64(y, 19n) ^ right64(y, 61n) ^ (y >> 6n))) & M64;
      }
    }
    let [a, b, c, d, e, f, g, h] = state as [bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint];
    for (let i = 0; i < 80; i++) {
      const one = h + (right64(e, 14n) ^ right64(e, 18n) ^ right64(e, 41n)) + ((e & f) ^ (~e & M64 & g)) + CUBES[i]! + w[i]!;
      const two = (right64(a, 28n) ^ right64(a, 34n) ^ right64(a, 39n)) + ((a & b) ^ (a & c) ^ (b & c));
      [a, b, c, d, e, f, g, h] = [(one + two) & M64, a, b, c, (d + one) & M64, e, f, g];
    }
    for (const [i, v] of [a, b, c, d, e, f, g, h].entries()) state[i] = (state[i]! + v) & M64;
  }
  const out = new DataView(new ArrayBuffer(64));
  state.forEach((v, i) => out.setBigUint64(i * 8, v));
  return new Uint8Array(out.buffer);
}

function crc32(raw: Uint8Array): Uint8Array {
  let crc = -1;
  for (const byte of raw) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return words([~crc]);
}
