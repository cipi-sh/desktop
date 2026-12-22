import type { Tone } from "../ui/Status.vue";

/** One line of the trail, from the API or from the server's own ledger. */
export interface AuditRecord {
  source?: "api" | "server";
  seq?: number;
  ts?: string;
  event?: string;
  method?: string;
  path?: string;
  tool?: string | null;
  status?: number;
  app?: string | null;
  token?: { name?: string } | null;
  actor?: string | null;
  actor_ip?: string | null;
  ip?: string | null;
  origin?: string;
  action?: string;
  command?: string;
  operator?: string;
  sudo_user?: string;
  key?: string;
  key_fp?: string;
}
export interface AuditMeta {
  total?: number;
  per_page?: number;
  page?: number;
  days?: number;
  truncated?: string | null;
  sources?: { api?: { available?: boolean }; server?: { available?: boolean; reason?: string } };
}
export interface Chain {
  chain?: "ok" | "empty" | "broken" | "unavailable" | string;
  records?: number;
  first_seq?: number;
  last_seq?: number;
  broken_at?: number;
  reason?: string;
  server?: Chain;
}

export interface AuditRow {
  key: string;
  at: string;
  who: string;
  /** The person a token was used for, or the SSH key of the session. */
  note: string;
  from: string;
  /** The address the API saw, when someone else's was handed on. */
  via: string;
  kind: string;
  what: string;
  command: string;
  app: string;
  result: { tone: Tone; word: string };
}

const EVENTS: Record<string, string> = { "api.request": "Change", "api.read": "Secret read", "mcp.call": "MCP tool", "auth.denied": "Refused" };
const ORIGINS: Record<string, string> = { ssh: "Over SSH", api: "Through the API", cron: "By cron", systemd: "By a timer", console: "At the console" };

export function auditRow(r: AuditRecord, i: number): AuditRow {
  const server = r.source === "server";
  const seen = r.ip ?? "";
  const claimed = r.actor_ip ?? "";
  const handedOn = !server && claimed !== "" && claimed !== seen;
  const status = r.status ?? 0;
  return {
    key: `${server ? "s" : "a"}${r.seq ?? i}`,
    at: r.ts ?? "",
    who: server ? r.operator || r.sudo_user || "root" : (r.token?.name ?? "-"),
    note: server ? (r.key ? `key ${r.key}` : (r.key_fp ?? "")) : (r.actor ?? ""),
    from: (handedOn ? claimed : seen) || "-",
    via: handedOn ? seen : "",
    kind: server ? (ORIGINS[r.origin ?? ""] ?? "On the server") : (EVENTS[r.event ?? ""] ?? r.event ?? ""),
    what: server ? (r.action ?? "") : r.tool || `${r.method ?? ""} ${(r.path ?? "").replace(/^\/api/, "")}`.trim(),
    command: server ? (r.command ?? "") : "",
    app: r.app ?? "",
    result: server ? { tone: "ok", word: "Done" } : status >= 400 ? { tone: "bad", word: status === 403 || status === 401 ? "Refused" : `Failed (${status})` } : { tone: "ok", word: status === 202 ? "Started" : "Done" },
  };
}

export function chainStory(name: string, c: Chain): { tone: Tone; text: string } {
  const n = (c.records ?? 0).toLocaleString("en-US");
  if (c.chain === "ok") return { tone: "ok", text: `${name}: intact. ${n} records, from ${c.first_seq ?? "?"} to ${c.last_seq ?? "?"}, each with the hash of the one before it.` };
  if (c.chain === "empty") return { tone: "idle", text: `${name}: nothing recorded yet.` };
  if (c.chain === "broken") return { tone: "bad", text: `${name}: broken at record ${c.broken_at ?? "?"}. ${c.reason ?? ""} Compare it with the copy that root keeps on the server.` };
  return { tone: c.chain === "unavailable" ? "idle" : "warn", text: `${name}: could not be checked. ${c.reason ?? ""}`.trim() };
}
