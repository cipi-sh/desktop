/** The arithmetic of the charts: axes with round numbers, times one recognises, points on a grid. */

/** A moment in unix seconds, its value, and the highest value within it when there is one. */
export type Point = readonly [time: number, value: number | null, peak?: number | null];

export type Ink = "green" | "blue" | "orange" | "violet" | "bad" | "quiet";
export const INK: Record<Ink, string> = {
  green: "var(--chart-green)",
  blue: "var(--chart-blue)",
  orange: "var(--chart-orange)",
  violet: "var(--chart-violet)",
  bad: "var(--chart-bad)",
  quiet: "var(--chart-quiet)",
};

export interface Series {
  key: string;
  label: string;
  ink: Ink;
  /** Bars of several series stand on each other. */
  as?: "line" | "area" | "bar";
  points: readonly Point[];
  /** What the third number of a point is called, "highest": it is drawn as a band only when it has a name. */
  peak?: string;
}

export interface Marker {
  t: number;
  kind: "deploy" | "ok" | "warn" | "crit";
  label: string;
}

/** What the values are, which decides the round numbers of the axis. */
export type Steps = "tens" | "whole" | "bytes";

function round(raw: number, steps: Steps): number {
  if (steps === "bytes" && raw >= 1) {
    const unit = 1024 ** Math.floor(Math.log(raw) / Math.log(1024));
    const inUnit = raw / unit;
    return ([1, 2, 4, 5, 8, 10, 16, 20, 25, 32, 50, 64, 100, 128, 200, 256, 512, 1024].find((n) => n >= inUnit) ?? 1024) * unit;
  }
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((n) => n * power >= raw - 1e-12) ?? 10) * power;
  return steps === "whole" ? Math.max(1, Math.ceil(step)) : step;
}

/** From nought to a round number at or above `max`, in three or four steps. */
export function valueTicks(max: number, steps: Steps = "tens", atMost?: number): number[] {
  const top = max > 0 && Number.isFinite(max) ? max : 1;
  if (atMost !== undefined && top <= atMost) {
    return [0, 1, 2, 3, 4].map((n) => (atMost * n) / 4);
  }
  const step = round(top / 4, steps);
  const ticks = [0];
  while (ticks[ticks.length - 1] < top - step * 1e-9) ticks.push(Number((step * ticks.length).toPrecision(12)));
  return ticks;
}

const STEPS = [60, 300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200, 86_400, 172_800, 432_000, 604_800, 1_209_600, 2_592_000, 7_776_000];

/** How far this computer's clock is from UTC at a moment, in seconds. */
const offsetAt = (time: number): number => -new Date(time * 1000).getTimezoneOffset() * 60;

/** Round hours of the reader's clock, or days, at most `most` of them. `utc` for days a server counted. */
export function timeTicks(from: number, to: number, most = 6, utc = false): number[] {
  const step = STEPS.find((s) => (to - from) / s <= most) ?? STEPS[STEPS.length - 1];
  const shift = (time: number): number => (utc ? 0 : offsetAt(time));
  const ticks: number[] = [];
  for (let wall = Math.ceil((from + shift(from)) / step) * step; ; wall += step) {
    const time = wall - shift(wall - shift(from));
    if (time > to) return ticks;
    if (time >= from) ticks.push(time);
  }
}

/** A tick's text: the clock within a day and a half, the day beyond it. */
export function tickText(time: number, span: number, utc = false): string {
  const zone = utc ? "UTC" : undefined;
  const at = new Date(time * 1000);
  if (span <= 129_600) return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(at);
  if (span > 86_400 * 400) return new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: zone }).format(at);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: zone }).format(at);
}

/** A moment in full, as the readout says it. A bucket of a day is only a day. */
export function momentText(time: number, step: number, utc = false): string {
  const zone = utc ? "UTC" : undefined;
  const at = new Date(time * 1000);
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: zone }).format(at).replace(",", "");
  if (step >= 86_400) return day;
  const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone });
  const start = clock.format(at);
  return step >= 300 ? `${day}, ${start} to ${clock.format(new Date((time + step) * 1000))}` : `${day}, ${start}`;
}

/** The step of a series when nobody said it: the shortest time between two points. */
export function stepOf(series: readonly Series[]): number {
  let step = Infinity;
  for (const { points } of series) {
    for (let i = 1; i < points.length; i++) step = Math.min(step, points[i][0] - points[i - 1][0]);
  }
  return Number.isFinite(step) && step > 0 ? step : 60;
}

/** Every moment any series has, in order. */
export function moments(series: readonly Series[]): number[] {
  return [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
}

/** Runs of points with nothing missing between them, so that a gap in the data is a gap in the line. */
export function runs(points: readonly Point[], step: number): Point[][] {
  const out: Point[][] = [];
  let run: Point[] = [];
  for (const point of points) {
    const last = run[run.length - 1];
    if (point[1] === null || (last && point[0] - last[0] > step * 2.5)) {
      if (run.length) out.push(run);
      run = [];
    }
    if (point[1] !== null) run.push(point);
  }
  if (run.length) out.push(run);
  return out;
}

/** The highest thing drawn: the tallest pile of bars, the highest line or peak. */
export function highest(series: readonly Series[]): number {
  const piles = new Map<number, number>();
  let top = 0;
  for (const s of series) {
    for (const [time, value, peak] of s.points) {
      if (s.as === "bar") piles.set(time, (piles.get(time) ?? 0) + (value ?? 0));
      else top = Math.max(top, value ?? 0, (s.peak && peak) || 0);
    }
  }
  return Math.max(top, ...piles.values());
}
