import type { Tone } from "../ui/Status.vue";

export interface Mailer {
  installed: boolean;
  enabled?: boolean;
  running?: boolean;
  hostname?: string;
  port?: number;
  implicit?: number | null;
  access?: string[];
  relay?: { host: string; port: number; user?: string | null } | null;
  domains?: number;
  users?: number;
  queue?: number;
  sent_today?: number;
  since?: string | null;
}
export interface MailCheck {
  id: string;
  status: "ok" | "warn" | "fail" | "skip" | string;
  title: string;
  detail?: string | null;
  fix?: string | null;
  record?: { name: string; type: string; value: string } | null;
}
export interface MailDomain {
  domain: string;
  selector?: string;
  limit: number;
  sent_today: number;
  users?: string[];
}
export interface MailUser {
  user: string;
  domain?: string;
  limit: number;
  sent_today: number;
}
/** What a new user, or a new password, is answered with. */
export interface MailLogin {
  user: string;
  password: string;
  host?: string;
  port?: number;
}
export interface Waiting {
  id: string;
  at: number;
  size: number;
  from: string;
  to: string[];
  reason?: string | null;
}
export interface Delivery {
  id: string;
  at: number;
  from: string;
  to: string;
  status: string;
  detail?: string | null;
  relay?: string | null;
}

export function checkState(status: string): { tone: Tone; word: string } {
  if (status === "ok") return { tone: "ok", word: "Fine" };
  if (status === "warn") return { tone: "warn", word: "Look at it" };
  return status === "fail" ? { tone: "bad", word: "Fails" } : { tone: "idle", word: "Not yet" };
}
export function deliveryState(status: string): { tone: Tone; word: string } {
  if (status === "sent") return { tone: "ok", word: "Delivered" };
  if (status === "deferred") return { tone: "warn", word: "To be tried again" };
  return status === "bounced" ? { tone: "bad", word: "Refused" } : { tone: "idle", word: status };
}

/** The lines a Laravel app needs to send through it. */
export function mailEnv(host: string, port: number, user = "", password = ""): string {
  return ["MAIL_MAILER=smtp", `MAIL_HOST=${host}`, `MAIL_PORT=${port}`, `MAIL_USERNAME=${user}`, `MAIL_PASSWORD=${password}`, "MAIL_ENCRYPTION=tls", ...(user ? [`MAIL_FROM_ADDRESS=${user}`] : [])].join("\n");
}

/** `sent` against a daily limit; without one there is nothing to be close to. */
export const usedOf = (sent: number, limit: number): number | null => (limit > 0 ? Math.round((sent / limit) * 100) : null);
