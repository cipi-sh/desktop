/** Reads a moment however it is written: seconds, milliseconds or microseconds
 *  since 1970, ISO 8601, or `2026-04-20 17:00` by the clock of `utc` or here. */
export function readMoment(text: string, utc: boolean, now = Date.now()): Date {
  const clean = text.trim();
  if (!clean || /^now$/i.test(clean)) return new Date(now);
  if (/^-?\d+(\.\d+)?$/.test(clean)) {
    const n = Number(clean);
    const size = Math.abs(n);
    return valid(new Date(size < 1e11 ? n * 1000 : size < 1e14 ? n : n / 1000));
  }
  const plain = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(clean) ?? european(clean);
  if (plain) {
    const [y, m, d, h, i, s] = plain.slice(1, 7).map((v) => Number(v ?? 0)) as [number, number, number, number, number, number];
    const made = utc ? new Date(Date.UTC(y, m - 1, d, h, i, s)) : new Date(y, m - 1, d, h, i, s);
    const day = utc ? made.getUTCDate() : made.getDate();
    if (m < 1 || m > 12 || day !== d || h > 23 || i > 59 || s > 59) throw new Error("There is no such date.");
    return made;
  }
  return valid(new Date(clean));
}

/** `20/04/2026 17:00`: the day comes first, as most of the world writes it. */
function european(text: string): (string | undefined)[] | null {
  const found = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  return found ? ["", found[3], found[2], found[1], found[4], found[5], found[6]] : null;
}

function valid(date: Date): Date {
  if (Number.isNaN(date.getTime())) throw new Error("This is not a date. Try 2026-04-20 17:00, or a number of seconds.");
  return date;
}

export function ago(date: Date, now = Date.now()): string {
  const seconds = Math.round((date.getTime() - now) / 1000);
  const words = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, size] of [["year", 31_557_600], ["month", 2_629_800], ["day", 86_400], ["hour", 3600], ["minute", 60]] as const) if (Math.abs(seconds) >= size) return words.format(Math.round(seconds / size), unit);
  return words.format(seconds, "second");
}

const two = (n: number): string => String(n).padStart(2, "0");
export const wall = (d: Date, utc: boolean): string =>
  utc
    ? `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`
    : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;

/** The week as ISO 8601 counts it, from Monday. */
export function week(date: Date): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const first = Date.UTC(day.getUTCFullYear(), 0, 1);
  return `${day.getUTCFullYear()}-W${two(Math.ceil(((day.getTime() - first) / 86_400_000 + 1) / 7))}`;
}

/** Each way of writing it that one may need. */
export function forms(date: Date, now = Date.now()): { label: string; value: string }[] {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [
    { label: "Seconds", value: String(Math.floor(date.getTime() / 1000)) },
    { label: "Milliseconds", value: String(date.getTime()) },
    { label: "ISO 8601", value: date.toISOString() },
    { label: "Database, in UTC", value: wall(date, true) },
    { label: `Here, in ${zone}`, value: wall(date, false) },
    { label: "HTTP and e-mail", value: date.toUTCString() },
    { label: "Week", value: week(date) },
    { label: "From now", value: ago(date, now) },
  ];
}
