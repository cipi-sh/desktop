export type Mode = "offload" | "primary";
export interface Primary {
  domains?: string[];
  origin?: string;
  assets?: string[];
  routes_vps?: string[];
  api_endpoint?: string;
  cert_status?: string;
  cert_records?: { type?: string; name?: string; value?: string }[];
  distribution_domain?: string;
  /** The domains point at CloudFront. */
  live?: boolean;
  cutover_at?: string | null;
  failback_at?: string | null;
}
export interface Lambda {
  enabled?: boolean;
  mode?: Mode;
  memory?: number;
  timeout?: number;
  concurrency?: number;
  concurrency_reserved?: boolean;
  routes?: string[];
  version?: string | null;
  alias_version?: string | null;
  release?: string | null;
  release_on_ec2?: string | null;
  in_sync?: boolean;
  deployed_at?: string | null;
  php?: string;
  arch?: string;
  functions?: Partial<Record<"web" | "artisan", string>>;
  env?: { synced_at?: string | null; ssm?: number; inline?: number };
  primary?: Primary | null;
}

export interface Form {
  mode: Mode;
  routes: string[];
  assets: string[];
  routesVps: string[];
  origin: string;
  memory: string;
  timeout: string;
  concurrency: string;
}
export const formOf = (live: Lambda): Form => ({
  mode: live.mode === "primary" ? "primary" : "offload",
  routes: [...(live.routes ?? [])],
  assets: [...(live.primary?.assets ?? [])],
  routesVps: [...(live.primary?.routes_vps ?? [])],
  origin: live.primary?.origin ?? "",
  memory: String(live.memory ?? 1024),
  timeout: String(live.timeout ?? 30),
  concurrency: String(live.concurrency ?? 10),
});

/** API Gateway gives up after 30 seconds, so the whole app cannot take longer than this. */
export const longest = (mode: Mode): number => (mode === "primary" ? 28 : 900);
export const withMode = (form: Form, mode: Mode): Form => ({ ...form, mode, timeout: Number(form.timeout) > longest(mode) ? String(longest(mode)) : form.timeout });

export const routeProblem = (route: string): string | null =>
  route !== "/" && /^\/[A-Za-z0-9._~+@:,=/-]*\/$/.test(route) && !route.includes("..") && !route.includes("//") ? null : `${route} is not a start of addresses. Begin and end it with /, such as /reports/.`;
export const keptProblem = (route: string): string | null => routeProblem(route) ?? (route.startsWith("/.well-known/") ? "What certificates need stays on this server already." : null);
export const assetProblem = (asset: string): string | null =>
  /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/.test(asset) && !asset.includes("..") ? null : `${asset} is not a file or folder of public/. Write it without the first /, such as build.`;

const between = (value: string, min: number, max: number): boolean => /^\d{1,5}$/.test(value) && Number(value) >= min && Number(value) <= max;
export function problemsOf(form: Form): Partial<Record<"routes" | "origin" | "memory" | "timeout" | "concurrency", string>> {
  const found: ReturnType<typeof problemsOf> = {};
  if (form.mode === "offload" && !form.routes.length) found.routes = "At least one, such as /reports/.";
  if (form.mode === "primary" && form.origin.trim() && !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(form.origin.trim())) found.origin = "A hostname such as origin.example.com.";
  if (!between(form.memory, 128, 10240)) found.memory = "From 128 to 10240 MB.";
  if (!between(form.timeout, 1, longest(form.mode))) found.timeout = `From 1 to ${longest(form.mode)} seconds.`;
  if (!between(form.concurrency, 1, 1000)) found.concurrency = "From 1 to 1000.";
  return found;
}

/** What the server takes. The kept addresses are always sent, so that none means none; files left out are found by the server. */
export function bodyOf(form: Form): Record<string, unknown> {
  const numbers = { mode: form.mode, memory: Number(form.memory), timeout: Number(form.timeout), concurrency: Number(form.concurrency) };
  if (form.mode === "offload") return { ...numbers, routes: form.routes };
  const origin = form.origin.trim().toLowerCase();
  return { ...numbers, ...(form.assets.length ? { assets: form.assets } : {}), routes_vps: form.routesVps, ...(origin ? { origin } : {}) };
}

export const issued = (primary: Primary): boolean => primary.cert_status === "ISSUED";
/** The step the move to CloudFront waits at. */
export function stepOf(primary: Primary): "certificate" | "distribution" | "move" | "live" {
  if (primary.live) return "live";
  if (primary.distribution_domain) return "move";
  return issued(primary) ? "distribution" : "certificate";
}
