/** What the user pastes or opens: a collection of Postman, an OpenAPI file, a
 *  curl command, or an address. */
import { readCurl } from "@/areas/toolbox/lib/curl";

import { understand, type Found } from "./discover";
import { emptyBody, newRequest, pair, type Auth, type Collection, type Environment, type Request } from "./model";
import { environmentFromPostman, fromPostman, isPostman, isPostmanEnvironment } from "./postman";
import { splitUrl } from "./send";
import { parse } from "./spec/read";

export type Brought =
  | { kind: "collection"; format: string; collection: Collection; left: string[]; found: Found | null }
  | { kind: "environment"; environment: Environment }
  | { kind: "request"; request: Request; left: string[] }
  | { kind: "address"; url: string };

export async function read(text: string, from: string): Promise<Brought> {
  const given = text.trim();
  if (/^(\$\s*)?curl(\.exe)?\s/.test(given)) return { kind: "request", ...fromCurl(given) };
  if (/^(https?:\/\/)?[\w.-]+(:\d+)?(\/\S*)?$/.test(given) && /[.:]/.test(given) && !given.includes("\n")) return { kind: "address", url: /^https?:/.test(given) ? given : `https://${given}` };
  const found = await understand(given, from, null, null);
  if (found) return { kind: "collection", format: found.format, collection: found.make(), left: [], found };
  const data = await parse(given);
  if (isPostman(data)) return { kind: "collection", format: "Postman", ...fromPostman(data), found: null };
  if (isPostmanEnvironment(data)) return { kind: "environment", environment: environmentFromPostman(data) };
  throw new Error("This is not something I can read. It takes OpenAPI and Swagger files, collections and environments of Postman, and curl commands.");
}

export function fromCurl(command: string): { request: Request; left: string[] } {
  const r = readCurl(command);
  const split = splitUrl(r.url);
  const headers = r.headers.map(([name, value]) => pair(name, value));
  const take = (name: string): string | null => {
    const at = headers.findIndex((h) => h.name.toLowerCase() === name);
    return at < 0 ? null : (headers.splice(at, 1)[0]?.value ?? null);
  };
  let auth: Auth = { type: "none" };
  const bearer = /^bearer\s+(.+)$/i.exec(headers.find((h) => h.name.toLowerCase() === "authorization")?.value ?? "");
  if (bearer) {
    take("authorization");
    auth = { type: "bearer", token: bearer[1] ?? "" };
  } else if (r.user !== null) {
    const [username = "", ...rest] = r.user.split(":");
    auth = { type: "basic", username, password: rest.join(":") };
  }
  const body = emptyBody();
  const type = headers.find((h) => h.name.toLowerCase() === "content-type")?.value.toLowerCase() ?? "";
  if (r.form.length) {
    Object.assign(body, { type: "multipart", fields: r.form.map(([name, value]) => ({ ...pair(name, value.replace(/^@/, "").replace(/;.*$/, value.startsWith("@") ? "" : "$&")), ...(value.startsWith("@") ? { file: true } : {}) })) });
  } else if (r.body !== null) {
    if (type.includes("json") || (!type && /^\s*[[{]/.test(r.body))) Object.assign(body, { type: "json", text: pretty(r.body) });
    else if (type.includes("xml")) Object.assign(body, { type: "xml", text: r.body });
    else if (!type || type.includes("urlencoded")) Object.assign(body, { type: "form", fields: [...new URLSearchParams(r.body)].map(([name, value]) => pair(name, value)) });
    else Object.assign(body, { type: "text", text: r.body });
    if (["json", "form"].includes(body.type) && /^(application\/json|application\/x-www-form-urlencoded)$/.test(type)) take("content-type");
  }
  return { request: newRequest({ method: r.method, url: split.url, query: split.query ?? [], headers, auth, body }), left: r.ignored };
}
export function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
