/** Numbers the pages about visitors share: answers by class, changes, countries. */
import type { Ink } from "../../../../ui/charts/scale";

export const number = (n: number | null | undefined): string => (n === null || n === undefined ? "-" : n.toLocaleString("en-US"));

export const milliseconds = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined) return "-";
  return ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1).replace(/\.0$/, "")} s` : `${Math.round(ms)} ms`;
};

const CLASSES: { key: string; label: string; ink: Ink }[] = [
  { key: "2xx", label: "Fine (2xx)", ink: "green" },
  { key: "3xx", label: "Redirected (3xx)", ink: "blue" },
  { key: "4xx", label: "Refused or not found (4xx)", ink: "orange" },
  { key: "5xx", label: "Failed (5xx)", ink: "bad" },
];

/** `{ "2xx": 90, … }` as the parts of a bar. */
export const answers = (classes: Readonly<Record<string, number | undefined>>): { key: string; label: string; value: number; ink: Ink }[] =>
  CLASSES.map((c) => ({ ...c, value: classes[c.key] ?? 0 }));

/** "up 7%", "down 12%", "as before", or null when there is nothing to compare with. */
export function change(now: number, before: number | null | undefined): string | null {
  if (!before) return null;
  const share = (now - before) / before;
  if (Math.abs(share) < 0.005) return "as before";
  return `${share > 0 ? "up" : "down"} ${Math.max(1, Math.round(Math.abs(share) * 100))}%`;
}

const names = new Intl.DisplayNames(["en"], { type: "region" });
export function countryName(code: string): string {
  if (!/^[A-Z]{2}$/i.test(code)) return "Not known";
  try {
    return names.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** `Chrome 131 on Windows` from the line a browser sends; a bot keeps its name. */
export function agentName(agent: string): string {
  if (!agent || agent === "-") return "No name given";
  const bot = /([\w.-]*(?:bot|crawl|spider|slurp|monitor|uptime|healthcheck)[\w.-]*)(?:\/([\d.]+))?/i.exec(agent);
  if (bot) return bot[1];
  const browser = /Edg\/(\d+)/.exec(agent)
    ? "Edge"
    : /(?:Chrome|CriOS)\/\d+/.test(agent)
      ? "Chrome"
      : /(?:Firefox|FxiOS)\/\d+/.test(agent)
        ? "Firefox"
        : /Safari\/|AppleWebKit/.test(agent)
          ? "Safari"
          : null;
  if (!browser) return agent.split(" ")[0];
  const system = /iPhone|iPad/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /Windows/.test(agent) ? "Windows" : /Mac OS X/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : null;
  return system ? `${browser} on ${system}` : browser;
}
