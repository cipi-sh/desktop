import type { DnsAnswer, DnsRecord } from "../api";
import { Findings, type Finding } from "./findings";

/** `user@host:port` of an address, whatever it starts and ends with. */
const authority = (typed: string): string => (typed.trim().replace(/^(mailto:|[a-z][a-z0-9+.-]*:\/\/)/i, "").split(/[/?#]/)[0] ?? "").replace(/^.*@/, "").replace(/>$/, "");

/** The name to ask about, out of whatever was pasted: an address, an e-mail, a
 *  host with its port. */
export function hostOf(typed: string): string {
  const text = authority(typed);
  return (/^\[[^\]]*\]/.exec(text)?.[0] ?? text.split(":")[0] ?? "").replace(/\.$/, "").toLowerCase();
}

/** The port an address names, if it does. */
export function portOf(typed: string): number | null {
  const found = /^(?:\[[^\]]*\]|[^:]*):(\d+)$/.exec(authority(typed))?.[1];
  return found ? Number(found) : null;
}

/** `a.b.example.com`, `b.example.com`, `example.com`: a registry answers only
 *  for the name somebody registered, and which one it is it says itself. */
export function parents(host: string): string[] {
  const labels = host.split(".");
  return labels.slice(0, Math.max(1, labels.length - 1)).map((_, i) => labels.slice(i).join("."));
}

export const recordsOf = (answers: readonly DnsAnswer[], kind: string): DnsRecord[] => answers.find((a) => a.kind === kind)?.records ?? [];
const texts = (answers: readonly DnsAnswer[]): string[] => recordsOf(answers, "TXT").map((r) => r.value.trim());

/** Asks for the texts of a name. */
export type Texts = (name: string) => Promise<string[]>;

/** The names the usual senders put their key under. */
export const SELECTORS = [
  "default", "google", "selector1", "selector2", "k1", "k2", "k3", "s1", "s2", "mail", "dkim", "smtp", "mandrill", "mxvault", "resend", "pm",
  "postmark", "brevo1", "brevo2", "mailjet", "zoho", "protonmail", "protonmail2", "fm1", "fm2", "fm3", "sig1", "cf2024-1", "mlsend", "krs",
] as const;

export interface Mail {
  mx: { priority: number; host: string }[];
  spf: string[];
  /** How many names a receiver looks up to read it. Ten is the most. */
  lookups: number | null;
  dkim: { selector: string; value: string }[];
  dmarc: string[];
}

/** What DNS says of the mail of a domain. */
export async function readMail(host: string, answers: readonly DnsAnswer[], ask: Texts, more: readonly string[] = []): Promise<Mail> {
  const spf = texts(answers).filter((t) => /^v=spf1(\s|$)/i.test(t));
  const selectors = [...new Set([...more, ...SELECTORS])];
  const [dmarc, lookups, dkim] = await Promise.all([
    ask(`_dmarc.${host}`).then((t) => t.filter((v) => /^v=dmarc1/i.test(v))),
    spf[0] ? countLookups(spf[0], ask) : null,
    Promise.all(
      selectors.map(async (selector) => {
        const value = (await ask(`${selector}._domainkey.${host}`).catch(() => [])).find((v) => /(^|;)\s*(v=dkim1|p=)/i.test(v));
        return value ? { selector, value } : null;
      }),
    ),
  ]);
  return {
    mx: recordsOf(answers, "MX")
      .map((r) => ({ priority: Number(r.value.split(/\s+/)[0]) || 0, host: (r.value.split(/\s+/)[1] ?? "").replace(/\.$/, "") }))
      .sort((a, b) => a.priority - b.priority),
    spf,
    lookups,
    dkim: dkim.filter((d): d is { selector: string; value: string } => !!d),
    dmarc,
  };
}

/** Each include, redirect, a, mx, exists and ptr costs one lookup, also inside
 *  what is included. It stops when there are too many anyway. */
export async function countLookups(spf: string, ask: Texts, seen = new Set<string>()): Promise<number> {
  let total = 0;
  for (const term of spf.split(/\s+/).slice(1)) {
    const inner = /^[+?~-]?include:(.+)$/i.exec(term)?.[1] ?? /^redirect=(.+)$/i.exec(term)?.[1];
    if (inner) {
      total += 1;
      if (seen.has(inner) || seen.size >= 15) continue;
      seen.add(inner);
      const next = (await ask(inner).catch(() => [])).find((t) => /^v=spf1(\s|$)/i.test(t));
      if (next) total += await countLookups(next, ask, seen);
    } else if (/^[+?~-]?(a|mx|ptr|exists)([:/]|$)/i.test(term)) total += 1;
  }
  return total;
}

/** Whether the mail of a domain arrives, and whether others can send in its
 *  name. */
export function judgeMail(host: string, mail: Mail): Finding[] {
  const f = new Findings();
  const refuses = mail.mx.length === 1 && mail.mx[0]?.host === "";
  if (refuses) f.info("mx", "The domain says it receives no mail");
  else if (mail.mx.length) f.pass("mx", mail.mx.length === 1 ? "There is a server for the mail" : `There are ${mail.mx.length} servers for the mail`, { examples: mail.mx.map((m) => `${m.priority} ${m.host}`) });
  else f.warn("mx", "There is no server for the mail", { why: "Nobody can write to an address of this domain.", fix: "Add an MX record, or MX 0 . when it is meant to be so." });

  const [spf] = mail.spf;
  const all = /(?:^|\s)([+?~-]?)all(?:\s|$)/i.exec(spf ?? "")?.[1];
  if (!spf) f.fail("spf", "SPF is missing", { why: "Receivers cannot tell which servers send for this domain.", fix: `Add a TXT on ${host}: v=spf1 include:<your sender> ~all`, weight: 3 });
  else if (mail.spf.length > 1) f.fail("spf", "There is more than one SPF record", { why: "Then receivers use none of them.", fix: "Put them together in one.", examples: mail.spf, weight: 3 });
  else if (all === "" || all === "+") f.fail("spf", "SPF lets anybody send", { fix: "End it with ~all or -all.", examples: [spf], weight: 3 });
  else if (all === undefined && !/redirect=/i.test(spf)) f.warn("spf", "SPF does not say what to do with the others", { fix: "End it with ~all or -all.", examples: [spf], weight: 3 });
  else if (all === "?") f.warn("spf", "SPF says nothing about the others", { fix: "End it with ~all or -all.", examples: [spf], weight: 3 });
  else f.pass("spf", "SPF says who can send", { examples: [spf], weight: 3 });
  if (mail.lookups !== null && mail.lookups > 10) f.fail("spf-lookups", `SPF needs ${mail.lookups} lookups`, { why: "After 10 receivers give up, and it counts as broken.", fix: "Take out the senders you no longer use.", weight: 2 });

  if (mail.dkim.length) {
    const revoked = mail.dkim.filter((d) => /p=\s*(;|$)/i.test(d.value));
    if (revoked.length === mail.dkim.length) f.warn("dkim", "The DKIM keys found are revoked", { examples: revoked.map((d) => d.selector), weight: 2 });
    else f.pass("dkim", "There is a DKIM key", { why: `Under ${mail.dkim.map((d) => d.selector).join(", ")}.`, weight: 2 });
  } else f.info("dkim", "No DKIM key under the usual names", { why: "DNS has no list of them. Its name is after s= in the DKIM-Signature of a message you sent: type it above." });

  const [dmarc] = mail.dmarc;
  const policy = /;\s*p\s*=\s*(\w+)/i.exec(dmarc ?? "")?.[1]?.toLowerCase();
  if (!dmarc) f.fail("dmarc", "DMARC is missing", { why: "Gmail and others ask for it from who sends a lot, and without it nobody refuses mail that pretends to be yours.", fix: `Start with a TXT on _dmarc.${host}: v=DMARC1; p=none; rua=mailto:dmarc@${host}`, weight: 3 });
  else if (policy === "none") f.warn("dmarc", "DMARC only watches", { why: "Mail that pretends to be yours still arrives.", fix: "When the reports are clean, move to p=quarantine and then p=reject.", examples: [dmarc], weight: 3 });
  else if (policy === "quarantine" || policy === "reject") f.pass("dmarc", policy === "reject" ? "DMARC refuses what is not yours" : "DMARC sends to spam what is not yours", { examples: [dmarc], weight: 3 });
  else f.fail("dmarc", "DMARC has no policy", { fix: "Add p=none, p=quarantine or p=reject.", examples: [dmarc], weight: 3 });
  return f.list;
}

export interface Registration {
  domain: string;
  registrar: string | null;
  expires: Date | null;
  since: Date | null;
  locked: boolean;
  nameservers: string[];
}

/** The few things worth reading of an RDAP answer. */
export function readRegistration(raw: unknown): Registration | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object") : []);
  const date = (action: string): Date | null => {
    const at = list(r.events).find((e) => e.eventAction === action)?.eventDate;
    const read = new Date(typeof at === "string" ? at : NaN);
    return Number.isNaN(read.getTime()) ? null : read;
  };
  const registrar = list(r.entities).find((e) => Array.isArray(e.roles) && e.roles.includes("registrar"));
  const card = Array.isArray(registrar?.vcardArray) ? (registrar.vcardArray[1] as unknown) : null;
  const name = Array.isArray(card) ? (card as unknown[][]).find((line) => line[0] === "fn")?.[3] : null;
  if (typeof r.ldhName !== "string") return null;
  return {
    domain: r.ldhName.toLowerCase(),
    registrar: typeof name === "string" && name ? name : null,
    expires: date("expiration"),
    since: date("registration"),
    locked: Array.isArray(r.status) && r.status.some((s) => /transfer prohibited/i.test(String(s))),
    nameservers: list(r.nameservers).map((n) => String(n.ldhName ?? "").toLowerCase()).filter(Boolean),
  };
}
