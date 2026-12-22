import type { Draft, Server, StatusReply } from "../api";
import { str } from "../lib/format";

/** What to run on the server to get a token. Every ability, so that nothing
 *  in the app is out of reach, now or after an update. */
export const TOKEN_COMMAND = "sudo cipi api token create --name=desktop --full-access";

export const emptyDraft = (): Draft => ({ name: "", url: "", token: "", production: false, access_client_id: "", access_client_secret: "" });

export const draftOf = (server: Server): Draft => ({
  ...emptyDraft(),
  name: server.name,
  url: server.url,
  production: server.production,
  access_client_id: server.access_client_id ?? "",
});

/** The API answers on names like these; the server's own name comes after. */
const GENERIC = new Set(["api", "cipi", "panel", "server", "www", "admin"]);

/** A name for a server nobody has named: `https://api.web-01.example.com` is `web-01`. */
export function suggestName(url: string): string {
  const host = url
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/[/:?#].*$/, "")
    .toLowerCase();
  if (host === "") return "";
  if (/^[\d.]+$/.test(host)) return `server-${host.replace(/\./g, "-")}`;
  const labels = host.split(".");
  const name = labels.length > 2 && GENERIC.has(labels[0] ?? "") ? labels[1] : labels[0];
  return (name ?? "").replace(/[^a-z0-9_-]/g, "-").replace(/^[^a-z0-9]+/, "");
}

/** The Cipi version in a `/status` answer. */
export function cipiVersion(status: StatusReply): string | null {
  const system = (status.system ?? {}) as Record<string, unknown>;
  return str(system.cipi) || str(status.cipi) || null;
}
