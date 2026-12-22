/** A UTC day, and the share of its checks that passed. `null` when nothing was measured. */
export type UptimeDay = readonly [time: number, percent: number | null];

export type UptimeTone = "ok" | "warn" | "bad" | "none";

export function uptimeTone(percent: number | null): UptimeTone {
  if (percent === null) return "none";
  if (percent >= 99.9) return "ok";
  return percent >= 99 ? "warn" : "bad";
}

/** `99.95%`, and `100%` only when it is: 99.996 is not. */
export function percentText(percent: number | null | undefined): string {
  if (percent === null || percent === undefined) return "no data";
  if (percent === 100) return "100%";
  return `${Math.min(99.99, Math.floor(percent * 100) / 100).toFixed(2).replace(/0$/, "").replace(/\.0$/, "")}%`;
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const dayText = (time: number): string => DAY.format(new Date(time * 1000));
