/**
 * The apps on the user's Cipi servers that are built from a repository, and
 * the commit each one serves. The servers are the Servers area's; only its two
 * commands are used here, so the Git area works the same without them.
 */
import { call } from "@/ipc/client";

import type { Remote } from "../api";

export interface Target {
  server: { id: string; name: string; production: boolean };
  app: string;
  env: string;
  branch: string;
  domain: string;
  /** The app this one is a preview of. */
  previewOf: string | null;
  /** What it serves, null before the first deploy. */
  live: { commit: string; subject: string; at: string } | null;
  /** Why its deploys could not be read. */
  problem: string | null;
}

/** Names a target in a list or an address. */
export const targetKey = (t: Target): string => `${t.server.id}/${t.app}`;

export interface Targets {
  targets: Target[];
  /** Servers that did not answer, by name. */
  silent: string[];
  /** How many servers the app knows, paused ones aside. */
  servers: number;
}

interface Server {
  id: string;
  name: string;
  production: boolean;
  paused: boolean;
}

type Json = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const rows = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]).filter((r) => r && typeof r === "object") : []);

function request<T>(server: string, method: "GET" | "POST", path: string, more: { query?: Json; body?: Json } = {}): Promise<T> {
  return call<T>("servers_request", {
    server,
    method,
    path,
    query: more.query ?? null,
    body: more.body ?? null,
    timeout: null,
  });
}

/** `git@github.com:Org/Shop.git` as `github.com/org/shop`, as the core does it. */
export function normalizeRemote(url: string): string {
  const tidy = url.trim().toLowerCase().replace(/\/+$/, "").replace(/\.git$/, "").replace(/\/+$/, "");
  const withScheme = /^(?:https?|ssh|git|git\+ssh):\/\/(?:[^/]*@)?([^/:]+)(?::[^/]*)?\/*(.*)$/.exec(tidy);
  const short = /^(?:[^/@]*@)?([^/:]+)[:/]\/*(.*)$/.exec(tidy);
  const found = withScheme ?? short;
  if (!found) return tidy;
  return found[2] ? `${found[1]}/${found[2]}` : found[1];
}

async function liveOf(server: Server, app: string): Promise<Pick<Target, "live" | "problem">> {
  try {
    const answer = await request<{ data?: { records?: unknown } }>(server.id, "GET", `/apps/${encodeURIComponent(app)}/deploy/audit`, {
      query: { days: 365 },
    });
    const last = rows(answer.data?.records).reverse().find((r) => text(r.commit) && r.event !== "failed");
    return {
      live: last ? { commit: text(last.commit), subject: text(last.subject), at: text(last.ts) } : null,
      problem: null,
    };
  } catch (e) {
    return { live: null, problem: e instanceof Error ? e.message : String(e) };
  }
}

const targetOf = async (server: Server, a: Json): Promise<Target> => ({
  server: { id: server.id, name: server.name, production: server.production },
  app: text(a.app),
  env: text(a.env) || "production",
  branch: text(a.branch),
  domain: text(a.domain),
  previewOf: text(a.preview_of) || null,
  ...(await liveOf(server, text(a.app))),
});

async function targetsOn(server: Server, wanted: ReadonlySet<string>): Promise<Target[]> {
  const answer = await request<{ data?: unknown }>(server.id, "GET", "/apps");
  return Promise.all(rows(answer.data).filter((a) => wanted.has(normalizeRemote(text(a.repository)))).map((a) => targetOf(server, a)));
}

/** Every app of every server that answers, whatever it is built from. */
export async function everyApp(): Promise<{ key: string; label: string; server: string; app: string }[]> {
  const servers = (await call<Server[]>("servers_list")).filter((s) => !s.paused);
  const answers = await Promise.allSettled(servers.map((s) => request<{ data?: unknown }>(s.id, "GET", "/apps")));
  return answers.flatMap((answer, i) => {
    const server = servers[i];
    if (answer.status === "rejected" || !server) return [];
    return rows(answer.value.data).map((a) => ({ key: `${server.id}/${text(a.app)}`, label: `${text(a.app)} on ${server.name}`, server: server.id, app: text(a.app) }));
  });
}

/** One app by its `targetKey`, for a site tied to it by hand. */
export async function findTarget(key: string): Promise<Target | null> {
  const at = key.indexOf("/");
  const server = (await call<Server[]>("servers_list")).find((s) => s.id === key.slice(0, at));
  if (!server) return null;
  const answer = await request<{ data?: unknown }>(server.id, "GET", "/apps");
  const found = rows(answer.data).find((a) => text(a.app) === key.slice(at + 1));
  return found ? targetOf(server, found) : null;
}

/** Asks every server for the apps built from these remotes. */
export async function findTargets(remotes: readonly Remote[]): Promise<Targets> {
  const servers = (await call<Server[]>("servers_list")).filter((s) => !s.paused);
  const wanted = new Set(remotes.map((r) => r.normalized));
  const answers = wanted.size ? await Promise.allSettled(servers.map((s) => targetsOn(s, wanted))) : [];
  return {
    targets: answers.flatMap((a) => (a.status === "fulfilled" ? a.value : [])),
    silent: servers.filter((_, i) => answers[i]?.status === "rejected").map((s) => s.name),
    servers: servers.length,
  };
}

const EVERY_MS = 2500;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** What a failed job says last, without the colours of a terminal. */
function lastLine(output: string): string {
  // eslint-disable-next-line no-control-regex
  const plain = output.replace(/\u001b\[[0-9;]*m/g, "");
  return plain.split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
}

/** Starts work on a server and waits for its end. */
async function work(server: string, path: string, body?: Json): Promise<void> {
  const started = await request<{ job_id?: unknown; data?: { job_id?: unknown } }>(server, "POST", path, { body });
  const job = started.job_id ?? started.data?.job_id;
  if (typeof job !== "string" && typeof job !== "number") return;
  for (;;) {
    await sleep(EVERY_MS);
    const now = await request<{ status?: string; output?: string }>(server, "GET", `/jobs/${encodeURIComponent(job)}`);
    if (now.status === "completed") return;
    if (now.status === "failed") throw new Error(lastLine(now.output ?? "") || "The server did not say why.");
  }
}

export const deploy = (target: Target): Promise<void> =>
  work(target.server.id, `/apps/${encodeURIComponent(target.app)}/deploy`);

export const createPreview = (target: Target, branch: string): Promise<void> =>
  work(target.server.id, `/apps/${encodeURIComponent(target.app)}/previews`, { branch });
