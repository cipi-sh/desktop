import type { Tone } from "../ui/Status.vue";
import { appType, type App } from "../views/apps/app";
import { count } from "./format";

export interface Check {
  ok?: boolean;
  host?: string;
  port?: number;
  auto_passphrase?: boolean;
  reason?: string | null;
  message?: string;
}

/** A plain Node app is not recreated by a transfer: its code comes from Git.
 *  A Laravel one in Rust or Go is, though it runs beside Node. */
export const moves = (app: App): boolean => appType(app) !== "node";

/** Where the target answers SSH: its address when it told one, else its name. */
export function sshHost(server: { ip: string | null; url: string }): string {
  if (server.ip) return server.ip;
  try {
    return new URL(server.url).hostname;
  } catch {
    return "";
  }
}

/** What the check found, in words, and whether the transfer may start. */
export function verdict(c: Check, known: boolean): { tone: Tone; ready: boolean; text: string } {
  if (c.ok && c.auto_passphrase) return { tone: "ok", ready: true, text: "The target accepts this server, and Cipi answers there." };
  if (c.ok) return { tone: "warn", ready: false, text: "The target answers, but its Cipi is too old for a transfer from here. Update it there with sudo cipi self-update, then check again." };
  const bad = (text: string): { tone: Tone; ready: boolean; text: string } => ({ tone: "bad", ready: false, text });
  switch (c.reason) {
    case "not-trusted":
      return { tone: "warn", ready: false, text: known ? "The target does not accept the key of this server, and it could not be added from here. Its token may not be allowed to: make a new one there." : "The target does not trust this server yet. Add the key below there, then check again." };
    case "unreachable":
      return bad("The target does not answer SSH at that address and port, asked from this server and not from your computer. A private address may be the one to use.");
    case "host-key-changed":
      return bad("The target is not the machine this server knew at that address. If you rebuilt it, forget the old one on this server, as root: ssh-keygen -R ADDRESS. Then check again.");
    case "no-cipi":
      return bad("SSH answers at that address, but Cipi does not. It is not a Cipi server, or its cipi user cannot run it.");
    case "no-key":
      return bad('This server has no key of its own yet. On it: sudo -u cipi ssh-keygen -t ed25519 -f /home/cipi/.ssh/id_ed25519 -N ""');
    default:
      return bad(c.message?.trim() || "The target could not be checked.");
  }
}

export function transferSummary(names: string[], everything: boolean, db: boolean, storage: boolean, target: string): string {
  const what = everything ? `Every app of this server (${names.length})` : names.length <= 4 ? names.join(", ") : count(names.length, "app");
  const data = [db ? "databases" : "", storage ? "uploaded files" : ""].filter(Boolean).join(" and ");
  return `${what} to ${target}, ${data ? `with ${data}` : "without databases or uploaded files"}. Apps that are already there are updated${data ? `, and their ${data} there are replaced` : ""}. The others are created. Nothing is removed or stopped on this server.`;
}
