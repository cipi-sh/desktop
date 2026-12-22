import { duration } from "./format";

export interface Rule {
  action: "allow" | "deny" | "reject" | "limit" | string;
  port: string;
  proto: string;
  from: string;
  direction?: string;
  interface?: string;
  app?: string;
  comment?: string;
  family?: string;
  kind?: "port" | "block" | "other" | string;
  managed_by?: string;
  protected?: boolean;
  removable?: boolean;
}
interface Jail {
  jail: string;
  banned?: string[];
  repeat_offenders?: boolean;
  bans?: { ip: string; left?: number | null; permanent?: boolean }[];
}
export interface CrowdSec {
  installed: boolean;
  running: boolean;
  bouncer?: string;
  mode?: string;
  rescue?: string;
  rescue_port?: number | null;
  rescue_off?: boolean;
  rescue_console_access?: boolean;
  recovery?: { kind: string; detail: string }[];
  allowlist?: string[];
  decisions?: { ip: string; reason?: string; duration?: string }[];
  ram_available_mb?: number;
  ram_required_mb?: number;
  enable_blockers?: string[];
}
export interface RealIp {
  enabled: boolean;
  provider?: string | null;
  header?: string | null;
  kept_by?: "real-ip" | "zero-trust" | "both" | "other" | null;
  ranges?: number;
  refreshed_at?: string | null;
  nightly_refresh?: boolean;
  can_disable?: boolean;
  bans_active?: boolean;
  url?: string | null;
  port?: number | null;
  addresses?: string[];
  sources?: { id: string; label: string; header: string }[];
}
interface RawProtocol {
  enabled?: boolean;
  available?: boolean;
  reason?: string | null;
  elsewhere?: string[];
}
export interface Protocols {
  nginx?: { version?: string | null; security?: string; floor?: string | null; autoupdate?: boolean };
  http2?: RawProtocol;
  http3?: RawProtocol & { https_vhosts?: number; vhosts?: number; without?: string[]; udp?: string; held_by?: string[] };
}
export interface Firewall {
  ufw: { installed: boolean; active: boolean; default_incoming?: string; rules?: Rule[] };
  protected_ports?: number[];
  zero_trust?: { lock_http?: boolean; lock_ssh?: boolean; by?: { http?: string[]; ssh?: string[] } };
  fail2ban?: { installed: boolean; running: boolean; attempts?: number | null; attempts_default?: number; attempts_custom?: number | null; attempts_pending?: boolean; findtime?: number; bantime?: number; jails?: Jail[] };
  crowdsec?: CrowdSec;
  real_ip?: RealIp | null;
  protocols?: Protocols | null;
}

export const portOf = (r: Rule): string => (r.port === "any" ? (r.proto === "any" ? "Every port" : `Every ${r.proto.toUpperCase()} port`) : r.proto === "any" ? r.port : `${r.port}/${r.proto}`);
export const fromOf = (r: Rule): string => `${r.from === "any" ? "Anywhere" : r.from}${r.interface ? ` on ${r.interface}` : ""}`;
export const familyOf = (family?: string): string => (family === "v4" ? "IPv4" : family === "v6" ? "IPv6" : "IPv4 and IPv6");

const OWNERS: Record<string, string> = { "zero-trust": "Zero Trust", http3: "HTTP/3", metrics: "Metrics", crowdsec: "CrowdSec", cipi: "Cipi" };
/** What keeps a rule there, when it is not one to remove by hand. */
export function keeperOf(r: Rule): { label: string; why: string } | null {
  const owner = OWNERS[r.managed_by ?? ""];
  if (r.managed_by === "http3") return { label: "HTTP/3", why: "It closes when HTTP/3 is turned off" };
  if (r.protected) return { label: "Kept open", why: "It is how the server is reached. Only Zero Trust closes it" };
  if (owner) return { label: owner, why: r.comment || `Changed with ${owner}` };
  return r.removable ? null : { label: "ufw", why: "Made on the server with ufw, and changed there" };
}

export interface Ban {
  ip: string;
  reason: string;
  sources: { from: string; label: string; left: string }[];
  /** This server can lift one of its bans and leave the others. */
  oneByOne: boolean;
}
const JAILS: Record<string, string> = { sshd: "Failed SSH logins", recidive: "Banned again and again" };
const JAIL = /^[A-Za-z0-9_.-]{1,64}$/;

/** One row for each address, whoever banned it. */
export function bansOf(f: Firewall): Ban[] {
  const jails = f.fail2ban?.jails ?? [];
  const oneByOne = jails.some((j) => j.bans !== undefined);
  const rows = new Map<string, Ban>();
  const row = (ip: string): Ban => {
    const found = rows.get(ip) ?? { ip, reason: "", sources: [], oneByOne };
    rows.set(ip, found);
    return found;
  };
  for (const jail of jails) {
    for (const ip of jail.banned ?? []) {
      const time = jail.bans?.find((b) => b.ip === ip);
      const left = time?.permanent ? "for good" : time?.left != null ? `${duration(time.left)} left` : "";
      row(ip).sources.push({ from: JAIL.test(jail.jail) ? jail.jail : "", label: JAILS[jail.jail] ?? jail.jail, left });
    }
  }
  for (const d of f.crowdsec?.decisions ?? []) {
    if (!d.ip) continue;
    const found = row(d.ip);
    found.reason = d.reason ?? "";
    found.sources.push({ from: "crowdsec", label: "CrowdSec", left: d.duration ? `${d.duration} left` : "" });
  }
  return [...rows.values()];
}

const NETWORKS: Record<string, string> = { cloudflare: "Cloudflare", tailscale: "Tailscale", netbird: "NetBird" };
export const networkName = (id: string): string => NETWORKS[id] ?? id;
export interface Lock {
  what: string;
  by: string[];
  /** The command that opens it again, where it can only be done on the server. */
  commands: string[];
}
/** The ports that Zero Trust closed to the world, and to whom they still answer. */
export function locksOf(f: Firewall): Lock[] {
  const zt = f.zero_trust;
  const by = (list: string[] | undefined): string[] => (list?.length ? list : ["cloudflare"]);
  const lock = (what: string, list: string[], command: (id: string) => string): Lock => ({ what, by: list.map(networkName), commands: list.map(command) });
  return [
    ...(zt?.lock_http ? [lock("HTTP and HTTPS", by(zt.by?.http), (id) => (id === "cloudflare" ? "sudo cipi zt unlock http" : `sudo cipi zt ${id} unlock http`))] : []),
    ...(zt?.lock_ssh ? [lock("SSH", by(zt.by?.ssh), (id) => (id === "cloudflare" ? "sudo cipi zt ssh unlock" : `sudo cipi zt ${id} unlock ssh`))] : []),
  ];
}

export interface Protocol {
  enabled: boolean;
  /** Why it cannot be turned on now, or null. */
  blocked: string | null;
  elsewhere: string[];
}
function whyBlocked(p: Protocols): string | null {
  const nginx = `nginx${p.nginx?.version ? ` ${p.nginx.version}` : ""}`;
  if (p.nginx?.security === "vulnerable") return `${nginx} lacks the latest security fixes${p.nginx.floor ? `, which ${p.nginx.floor} has` : ""}. Update it on the server first: sudo cipi nginx upgrade`;
  if (p.nginx?.security === "distro") return `${nginx} comes from Ubuntu's archive, which the nightly update does not reach. Update it on the server first: sudo cipi nginx upgrade`;
  return null;
}
export function protocolOf(p: Protocols, which: "http2" | "http3"): Protocol {
  const raw = p[which];
  const elsewhere = raw?.elsewhere ?? [];
  const blocked = whyBlocked(p) ?? (raw?.available ? null : raw?.reason || "The nginx of this server cannot do it.") ?? (which === "http3" && elsewhere.length ? `QUIC is already set up in a configuration Cipi did not write: ${elsewhere.join(", ")}` : null);
  return { enabled: raw?.enabled === true, blocked: raw?.enabled ? null : blocked, elsewhere };
}
/** What stands between a visitor and HTTP/3 once it is on: the UDP port. */
export function quicPort(p: Protocols): "open" | "closed" | "held" | "unfiltered" {
  const h = p.http3;
  if (h?.udp === "open") return "open";
  if (h?.udp === "no-firewall") return "unfiltered";
  return h?.held_by?.length ? "held" : "closed";
}

/** `8080`, or a range `8000:8100`. */
export function portProblem(v: string): string | null {
  const [low = "", high, more] = v.trim().split(":");
  const ok = (n: string): boolean => /^\d{1,5}$/.test(n) && Number(n) >= 1 && Number(n) <= 65535;
  const fine = more === undefined && ok(low) && (high === undefined || (ok(high) && Number(high) > Number(low)));
  return fine ? null : "A port, or a range such as 8000:8100";
}
/** A network so large that blocking it would shut half of the world out. */
export function tooWide(v: string): boolean {
  const [address = "", bits] = v.split("/");
  return bits !== undefined && Number(bits) < (address.includes(":") ? 16 : 8);
}
