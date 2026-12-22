export interface AppRedirect {
  enabled?: boolean;
  to?: string;
  code?: number;
  keep_path?: boolean;
}
export interface PathRedirect {
  from: string;
  to?: string;
  code?: number;
  keep_path?: boolean;
}
export interface Redirects {
  redirect?: AppRedirect | null;
  redirects?: PathRedirect[];
}
export interface Proxy {
  prefix: string;
  upstream?: string;
  strip_prefix?: boolean;
  preserve_host?: boolean;
  timeout?: number;
  buffering?: boolean;
}

export const CODES = [
  { value: "301", label: "301, for good" },
  { value: "302", label: "302, for now" },
  { value: "308", label: "308, for good, keeps the method" },
  { value: "307", label: "307, for now, keeps the method" },
];

const isUrl = (value: string): boolean => /^https?:\/\/[^\s/]+/i.test(value);

export function targetProblem(value: string, hosts: readonly string[]): string | null {
  const to = value.trim();
  if (!isUrl(to)) return "A whole address, such as https://new.example.com.";
  const host = to.replace(/^https?:\/\//i, "").split(/[/:?#]/)[0]?.toLowerCase() ?? "";
  return hosts.includes(host) ? `${host} is this app, so visitors would go round in circles.` : null;
}

export function pathProblem(value: string): string | null {
  const from = value.trim();
  if (!from.startsWith("/")) return "A path starts with /.";
  if (from === "/") return "To move the whole site, use the redirect above.";
  return from.length > 512 || /\s/.test(from) ? "A path without spaces." : null;
}

export const pathTargetProblem = (value: string): string | null =>
  value.trim().startsWith("/") || isUrl(value.trim()) ? null : "A path of this app, or a whole address with https://.";

export function proxyProblems(proxy: { prefix: string; upstream: string; timeout: string; strip: boolean }): Record<string, string | null> {
  const upstream = proxy.upstream.trim();
  const hasPath = /^https?:\/\/[^/]+\/.+/i.test(upstream);
  return {
    prefix: proxy.prefix.trim().startsWith("/") && proxy.prefix.trim() !== "/" ? null : "A path such as /api/.",
    upstream: !isUrl(upstream) ? "An address such as http://127.0.0.1:3000." : hasPath && !proxy.strip ? "An address with a path needs the prefix taken off, below." : null,
    timeout: /^\d+$/.test(proxy.timeout.trim()) && Number(proxy.timeout) >= 1 && Number(proxy.timeout) <= 3600 ? null : "Between 1 and 3600 seconds.",
  };
}

/** What a rule does, in words. */
export function describe(rule: PathRedirect): string {
  const code = rule.code ?? 301;
  const parts = [`${code}, ${code === 302 || code === 307 ? "for now" : "for good"}`];
  if (rule.from.endsWith("/")) parts.push(rule.keep_path === false ? "everything under it goes to that one address" : "the rest of the path is kept");
  return parts.join(", ");
}
