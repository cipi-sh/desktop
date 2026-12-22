import type { Tone } from "../ui/Status.vue";

interface Guard {
  enabled?: boolean;
  paths?: string[];
  allow?: string[];
}
export interface Mesh {
  enabled?: boolean;
  provider?: string | null;
  label?: string;
  connected?: boolean;
  state?: string;
  ip?: string;
  fqdn?: string;
  network?: string;
  control_url?: string | null;
  key_expiry?: string | null;
  key_expires_in_days?: number | null;
  peers?: { total?: number; online?: number };
  ssh?: { provider_ssh?: boolean; command?: string; seen?: { at?: string; from?: string } | null };
  lock?: { ssh?: boolean; http?: boolean };
  warnings?: string[];
  /** How whoever asks reaches the server, and what that forbids. */
  panel?: { via?: string; from?: string | null; blocked?: { lock_ssh?: string | null; lock_http?: string | null; disable?: string | null } } | null;
}
export interface ZtDetails {
  enabled?: boolean;
  token?: boolean;
  tunnel?: { name?: string; status?: string; running?: boolean; replica?: boolean; replica_from?: string | null; connectors?: { origin_ips?: string[]; conns?: number; this_server?: boolean }[] } | null;
  real_ip?: boolean;
  lock?: { http?: boolean; http_mode?: string | null; ssh?: boolean };
  hostnames?: { app?: string; domains?: string[]; access?: Guard | null; service_tokens?: string[]; purge_on_deploy?: boolean; preview?: { parent?: string } | null }[];
  gui?: { domain?: string; on_tunnel?: boolean; access?: Guard | null; service_tokens?: string[] } | null;
  api?: { domain?: string; on_tunnel?: boolean; access?: Guard | null; service_tokens?: string[] } | null;
  ssh?: { hostname?: string; access?: Guard | null; certificates?: { enabled?: boolean; users?: Record<string, string[]> } } | null;
  tcp?: { hostname?: string; service?: string; port?: number; allow?: string[] }[];
  missing?: string[];
  mesh?: Mesh | null;
}
export interface ZeroTrust {
  enabled?: boolean;
  cloudflared?: string;
  tunnel?: string | null;
  ssh_hostname?: string | null;
  raw?: string;
  details?: ZtDetails | null;
}

export function guardOf(g: Guard | null | undefined): string {
  if (!g?.enabled) return "Anyone";
  const who = g.allow?.length ? (g.allow.join() === "none" ? "Service tokens only" : g.allow.join(", ")) : "Whoever signs in";
  return g.paths?.length ? `${who}, on ${g.paths.join(", ")}` : who;
}

export interface Published {
  key: string;
  name: string;
  app: string | null;
  note: string;
  domains: string[];
  access: string;
  tokens: string[];
}
/** Everything the tunnel serves, in one list. */
export function publishedBy(d: ZtDetails): Published[] {
  const apps = (d.hostnames ?? []).map((h) => ({ name: h.app ?? "", app: h.app ?? null, note: h.preview ? `preview of ${h.preview.parent ?? ""}` : h.purge_on_deploy ? "clears the Cloudflare cache after a deploy" : "", domains: h.domains ?? [], access: guardOf(h.access), tokens: h.service_tokens ?? [] }));
  const own = ([["The web panel", d.gui], ["The API", d.api]] as const).flatMap(([name, at]) => (at?.on_tunnel ? [{ name, app: null, note: "", domains: at.domain ? [at.domain] : [], access: guardOf(at.access), tokens: at.service_tokens ?? [] }] : []));
  const tcp = (d.tcp ?? []).map((t) => ({ name: t.service ?? "tcp", app: null, note: `127.0.0.1:${t.port ?? ""}`, domains: t.hostname ? [t.hostname] : [], access: t.allow?.length ? t.allow.join(", ") : "Whoever signs in", tokens: [] }));
  const users = Object.entries(d.ssh?.certificates?.enabled ? (d.ssh.certificates.users ?? {}) : {}).map(([user, people]) => `${user} for ${people.join(", ")}`);
  const ssh = d.ssh?.hostname ? [{ name: "SSH", app: null, note: users.length ? `short-lived certificates: ${users.join("; ")}` : "", domains: [d.ssh.hostname], access: guardOf(d.ssh.access), tokens: [] }] : [];
  return [...apps, ...own, ...tcp, ...ssh].map((p) => ({ ...p, key: `${p.name}-${p.domains.join()}` }));
}

export function meshState(m: Mesh): { tone: Tone; word: string } {
  if (!m.enabled) return { tone: "idle", word: "Off" };
  if (!m.connected) return { tone: "bad", word: "Disconnected" };
  return m.warnings?.length ? { tone: "warn", word: "Connected, with something to look at" } : { tone: "ok", word: "Connected" };
}
export function keyLife(m: Mesh): string | null {
  if (m.provider !== "tailscale") return null;
  if (!m.key_expiry) return "Does not expire";
  const day = m.key_expiry.slice(0, 10);
  const left = m.key_expires_in_days;
  if (left != null && left <= 0) return `Expired on ${day}`;
  return `Expires on ${day}${left != null ? `, in ${left} ${left === 1 ? "day" : "days"}` : ""}`;
}
/** What closing the ports would do to this very app. */
export function routeOf(m: Mesh): string | null {
  const from = m.panel?.from ? ` (from ${m.panel.from})` : "";
  switch (m.panel?.via) {
    case undefined:
      return null;
    case "mesh":
      return `This app reaches the server over ${m.label ?? "the network"}${from}. Closing the web ports does not cut it off; leaving the network would.`;
    case "tunnel":
      return "This app reaches the server through its Cloudflare tunnel, so closing the web ports does not cut it off.";
    case "public":
      return `This app reaches the server on its public address${from}. Closing the web ports would cut it off, so the server refuses.`;
    default:
      return `The server cannot tell how this app reaches it${from}, so it refuses to close the web ports from here.`;
  }
}

export const MESH_RULES = {
  key: (v: string): string | null => (/^[A-Za-z0-9._~:?&=%+/-]{8,512}$/.test(v) ? null : "This does not look like a key"),
  hostname: (v: string): string | null => (/^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(v) ? null : "Letters, digits and dashes, up to 63"),
  control_url: (v: string): string | null => (/^https?:\/\/[A-Za-z0-9._-]+(:[0-9]{1,5})?(\/[A-Za-z0-9._~/-]*)?$/.test(v) ? null : "An address such as https://headscale.example.com"),
  tag: (v: string): string | null => (/^(tag:)?[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(v) ? null : `${v} is not a tag: letters, digits and dashes`),
} as const;
