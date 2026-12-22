import { day, daysUntil, count, num } from "../../../lib/format";
import type { Tone } from "../../../ui/Status.vue";

/** A certificate of one's own, as the server tells it. Never the key. */
export interface OwnCertificate {
  installed?: boolean;
  /** The app is served with it. */
  active?: boolean;
  names?: string[];
  subject?: string;
  issuer?: string;
  self_signed?: boolean;
  expires_at?: string | null;
  not_after?: string | null;
  days_left?: number | null;
  chain_length?: number | null;
}

const MAX_BYTES = 262_144;
const labels = (text: string): string[] => [...text.replace(/\r\n?/g, "\n").matchAll(/^-----BEGIN ([A-Z0-9 ]+)-----\s*$/gm)].map((m) => m[1] ?? "");
const isKey = (label: string): boolean => label.endsWith("PRIVATE KEY");

export interface Pem {
  certificate: string;
  key: string;
  chain: string;
}

/** What is wrong with the text, before any of it leaves the app. The server
 *  checks the rest. No reason ever quotes the key. */
export function pemProblems({ certificate, key, chain }: Pem): Partial<Record<keyof Pem, string>> {
  const found: Partial<Record<keyof Pem, string>> = {};
  const certs = labels(certificate);
  if (certificate.trim() === "") found.certificate = "Paste the certificate.";
  else if (certs.some(isKey)) found.certificate = "This holds a private key, which goes in its own field.";
  else if (!certs.includes("CERTIFICATE") && !certs.includes("TRUSTED CERTIFICATE")) found.certificate = "Not a PEM certificate: it starts with -----BEGIN CERTIFICATE-----. Convert a .der, .p12 or .pfx file with openssl first.";
  else if (certificate.length + key.length + chain.length > MAX_BYTES) found.certificate = "More than 256 KB. A certificate, its chain and a key are a few.";

  const keys = labels(key).filter(isKey);
  if (key.trim() === "") found.key = "Paste the private key of the certificate.";
  else if (keys.length === 0) found.key = "Not a PEM private key: it starts with -----BEGIN PRIVATE KEY-----.";
  else if (keys.length > 1) found.key = "This holds more than one key.";
  else if (keys[0] === "ENCRYPTED PRIVATE KEY" || /^Proc-Type:\s*4,ENCRYPTED/im.test(key)) found.key = "This key has a passphrase, which the web server cannot type. Remove it first: openssl pkey -in key.pem -out key-plain.pem";

  if (chain.trim() !== "") {
    const more = labels(chain);
    if (more.some(isKey)) found.chain = "This holds a private key. The chain is only the certificates of the authority.";
    else if (!more.includes("CERTIFICATE")) found.chain = "Not a PEM certificate.";
  }
  return found;
}

/** When it expires, and how much that matters. */
export function expiry(certificate: OwnCertificate): { tone: Tone; text: string } {
  const until = certificate.expires_at ?? certificate.not_after ?? null;
  const days = num(certificate.days_left) ?? daysUntil(until);
  const on = until ? ` on ${day(until)}` : "";
  if (days === null) return { tone: "idle", text: "Unknown" };
  if (days < 0) return { tone: "bad", text: `Expired ${count(-days, "day")} ago` };
  if (days === 0) return { tone: "bad", text: "Expires today" };
  return { tone: days <= 30 ? "warn" : "ok", text: `In ${count(days, "day")}${on ? `,${on}` : ""}` };
}

export interface WwwPair {
  primary?: string;
  apex?: string | null;
  www?: string | null;
  redirect?: "to-root" | "from-root" | null;
}

/** What each choice about www does, said with the app's own names. */
export function wwwChoices(pair: WwwPair): { value: string; label: string }[] {
  return [
    { value: "", label: "Both answer" },
    { value: "to-root", label: `Always ${pair.apex}` },
    { value: "from-root", label: `Always ${pair.www}` },
  ];
}
