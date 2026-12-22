/** What an app refuses before it runs: the rules, and what the server accepts of them. */
export interface Rate {
  path: string;
  rate: string;
  method: string;
  burst: number;
}
export interface IpRule {
  type: "allow" | "deny";
  path: string;
  ips: string[];
  except?: string[];
}
export interface Exclusion {
  rule: number | string;
  path?: string;
  param?: string;
}
export type WafMode = "off" | "detect" | "block";
export interface Waf {
  mode: WafMode;
  paranoia: number;
  threshold: number;
  preset: string;
  body_limit: number;
  upload_limit: number;
  oversize: string;
  exclusions: Exclusion[];
  skip: string[];
}
export interface Rules {
  rate: Rate[];
  ip: IpRule[];
  block: string[];
  bots: { lists: string[]; custom: string[] };
  waf: Waf;
}
export interface WafState {
  installed?: boolean;
  running?: boolean;
  failure?: string;
  always_skipped?: string[];
  last_24h?: { blocked: number; would_block: number; flagged: number };
}
export interface Shield extends Partial<Omit<Rules, "waf">> {
  active?: boolean;
  bot_lists?: string[];
  limits?: Partial<Record<"rate" | "ip" | "block" | "bots" | "skip" | "exclusions", number>>;
  waf?: Partial<Waf> & WafState;
}

/** Only what one may change: the state of the engine is the server's to tell. */
export const rulesOf = (live: Shield): Rules => ({
  rate: live.rate ?? [],
  ip: live.ip ?? [],
  block: live.block ?? [],
  bots: { lists: live.bots?.lists ?? [], custom: live.bots?.custom ?? [] },
  waf: {
    mode: live.waf?.mode ?? "off",
    paranoia: Number(live.waf?.paranoia ?? 1),
    threshold: Number(live.waf?.threshold ?? 5),
    preset: live.waf?.preset ?? "",
    body_limit: Number(live.waf?.body_limit ?? 131_072),
    upload_limit: Number(live.waf?.upload_limit ?? 33_554_432),
    oversize: live.waf?.oversize ?? "pass",
    exclusions: live.waf?.exclusions ?? [],
    skip: live.waf?.skip ?? [],
  },
});

export const PARTS = { rate: "rate limits", ip: "addresses", block: "blocked paths", bots: "bots", waf: "firewall" } as const;
export type Part = keyof typeof PARTS;

/** The parts that differ. Only they are sent, so that the others stay as the server has them. */
export const changedParts = (before: Rules, after: Rules): Part[] => (Object.keys(PARTS) as Part[]).filter((part) => JSON.stringify(before[part]) !== JSON.stringify(after[part]));

export const countRules = (rules: Rules): number => rules.rate.length + rules.ip.length + rules.block.length + rules.bots.lists.length + rules.bots.custom.length;

export const BOTS: Record<string, { label: string; hint: string }> = {
  ai: { label: "AI crawlers", hint: "GPTBot, ClaudeBot, CCBot and others that read sites for AI models and AI search." },
  seo: { label: "SEO crawlers", hint: "Ahrefs, Semrush, MJ12 and the like. Not the search engines." },
  scanners: { label: "Scanners", hint: "sqlmap, nikto, nuclei, wpscan: tools that look for holes." },
  empty: { label: "No user agent", hint: "Requests that do not say who sends them." },
};
export const METHODS = ["ANY", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((value) => ({ value, label: value === "ANY" ? "Any method" : value }));

export function splitRate(rate: string): { count: string; per: "m" | "s" } {
  const [count, per] = rate.split("r/");
  return { count, per: per === "s" ? "s" : "m" };
}

const PATH = /^\/[^\s"'\\;{}]{0,254}$/;
export function pathProblem(path: string): string | null {
  if (!path.startsWith("/")) return "A path starts with /. A * stands for anything, as in /admin/*.";
  return PATH.test(path) ? null : "A path has no spaces, quotes, semicolons or braces.";
}
export function addressProblem(address: string): string | null {
  const [ip, bits, more] = address.split("/");
  const v4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split(".").every((n) => Number(n) <= 255);
  const v6 = /^[0-9a-f:]{2,39}$/i.test(ip) && ip.includes(":");
  const size = bits === undefined || (/^\d{1,3}$/.test(bits) && Number(bits) <= (v4 ? 32 : 128));
  return (v4 || v6) && size && more === undefined ? null : `${address} is not an address or a network, such as 203.0.113.7 or 198.51.100.0/24.`;
}
export const agentProblem = (word: string): string | null => (/^[^\s"'\\;{}]{2,64}$/.test(word) ? null : "One word of the user agent, such as SemrushBot.");

export interface RateProblems {
  path?: string;
  count?: string;
  burst?: string;
}
export function rateProblems(rate: Rate, all: readonly Rate[]): RateProblems {
  const problems: RateProblems = {};
  const path = pathProblem(rate.path);
  if (path) problems.path = path;
  else if (all.some((other) => other !== rate && other.path === rate.path && other.method === rate.method)) problems.path = "There is a limit for this path already.";
  if (!/^[1-9]\d{0,4}$/.test(splitRate(rate.rate).count)) problems.count = "1 to 99999 requests.";
  if (!Number.isInteger(rate.burst) || rate.burst < 0 || rate.burst > 9999) problems.burst = "0 to 9999 at once.";
  return problems;
}
export const exclusionProblem = (e: Exclusion): string | null => (/^[1-9]\d{2,6}$/.test(String(e.rule)) ? (e.path ? pathProblem(e.path) : null) : "The number of a rule, such as 942100.");

/** Why the draft cannot be applied yet, or null. */
export function rulesProblem(rules: Rules): string | null {
  if (rules.rate.some((r) => Object.keys(rateProblems(r, rules.rate)).length)) return "A rate limit is not complete";
  if (rules.ip.some((r) => pathProblem(r.path) || !r.ips.length)) return "A rule about addresses has no address or no path";
  if (rules.waf.exclusions.some(exclusionProblem)) return "A rule turned off has no number";
  return rules.waf.threshold >= 1 && rules.waf.threshold <= 100 ? null : "The threshold is a number from 1 to 100";
}

/** What is sent: numbers as numbers, and nothing empty. */
export function toSend(rules: Rules, parts: readonly Part[]): Partial<Rules> {
  const clean: Rules = {
    ...rules,
    ip: rules.ip.map(({ type, path, ips, except }) => (type === "allow" ? { type, path, ips, except: except ?? [] } : { type, path, ips })),
    waf: {
      ...rules.waf,
      exclusions: rules.waf.exclusions.map((e) => ({ rule: Number(e.rule), ...(e.path ? { path: e.path } : {}), ...(e.param ? { param: e.param } : {}) })),
    },
  };
  return Object.fromEntries(parts.map((part) => [part, clean[part]]));
}

export function denyAddress(rules: Rules, address: string): void {
  const everywhere = rules.ip.find((r) => r.type === "deny" && r.path === "/*");
  if (everywhere) everywhere.ips = [...new Set([...everywhere.ips, address])];
  else rules.ip.push({ type: "deny", path: "/*", ips: [address] });
}

export const isExcluded = (rules: Rules, rule: number, path: string): boolean => rules.waf.exclusions.some((e) => Number(e.rule) === rule && (!e.path || e.path === path) && !e.param);

/** Turns a rule off where it misread, not everywhere. */
export function excludeRule(rules: Rules, rule: number, path: string): void {
  if (!isExcluded(rules, rule, path)) rules.waf.exclusions.push({ rule, path });
}

export interface Fired {
  id: number;
  msg: string;
  data?: string;
}
export interface WafEvent {
  time: string;
  action: string;
  ip: string;
  method: string;
  uri: string;
  status?: number;
  score?: number;
  rules: Fired[];
}
export interface WafTop {
  total: number;
  hours?: { hour: string; blocked: number; other: number }[];
  rules?: { id: number; msg: string; count: number }[];
  ips?: { ip: string; count: number }[];
  paths?: { path: string; count: number }[];
}
export interface WafVerdict {
  blocked: boolean;
  would_block: boolean;
  score: number;
  threshold: number;
  ms: number;
  rules?: Fired[];
}

/** This one only says that the sum of the others was too high: off, it would let everything through. */
export const SUM = 949110;
export const cause = (event: WafEvent): Fired | null => event.rules.find((rule) => rule.id !== SUM) ?? null;
export const pathOf = (event: WafEvent): string => event.uri.split("?")[0];
