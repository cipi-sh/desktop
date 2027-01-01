import { last } from "./words";

/** Five fields of cron: what they mean, when they come next, and how Laravel
 *  writes them. */
export interface Cron {
  fields: [string, string, string, string, string];
  minutes: number[];
  hours: number[];
  days: number[];
  months: number[];
  weekdays: number[];
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NICKNAMES: Record<string, string> = { "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *" };

const FIELDS = [
  { name: "minute", from: 0, to: 59, words: [] },
  { name: "hour", from: 0, to: 23, words: [] },
  { name: "day of the month", from: 1, to: 31, words: [] },
  { name: "month", from: 1, to: 12, words: MONTHS },
  { name: "day of the week", from: 0, to: 7, words: WEEKDAYS },
] as const;

/** Reads a line of cron. A command after the fields is left out. */
export function readCron(text: string): Cron {
  const clean = text.trim().toLowerCase();
  const parts = (NICKNAMES[clean.split(/\s+/)[0] ?? ""] ?? clean).split(/\s+/);
  if (clean.startsWith("@reboot")) throw new Error("@reboot runs when the computer starts, and never at a time.");
  if (parts.length < 5) throw new Error(`${parts[0] ? (parts.length === 1 ? "There is 1 field" : `There are ${parts.length} fields`) : "There are no fields"}: cron has five, minute, hour, day, month and day of the week.`);
  const fields = parts.slice(0, 5) as Cron["fields"];
  const [minutes, hours, days, months, week] = fields.map((field, i) => values(field, i)) as [number[], number[], number[], number[], number[]];
  // Sunday is both 0 and 7.
  return { fields, minutes, hours, days, months, weekdays: [...new Set(week.map((d) => d % 7))].sort((a, b) => a - b) };
}

function values(field: string, index: number): number[] {
  const { name, from, to, words } = FIELDS[index]!;
  const wrong = (): never => {
    throw new Error(`"${field}" is not a ${name}: it goes from ${from} to ${index === 4 ? "7, with Sunday 0 or 7" : to}.`);
  };
  const number = (word: string): number => {
    const named = words.findIndex((w) => w.slice(0, 3).toLowerCase() === word);
    const n = named >= 0 ? named + (index === 3 ? 1 : 0) : /^\d+$/.test(word) ? Number(word) : NaN;
    return n >= from && n <= to ? n : wrong();
  };
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const [range = "", every, ...rest] = part.split("/");
    const step = every === undefined ? 1 : /^[1-9]\d*$/.test(every) ? Number(every) : wrong();
    if (rest.length) wrong();
    const [first = "", second, ...more] = range.split("-");
    if (more.length) wrong();
    const start = range === "*" ? from : number(first);
    // `5/10` goes on to the end, as `5-59/10`.
    const end = range === "*" ? (index === 4 ? 6 : to) : second !== undefined ? number(second) : every !== undefined ? to : start;
    if (end < start) wrong();
    for (let n = start; n <= end; n += step) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/** With both a day of the month and one of the week, either will do. */
function isDay(cron: Cron, day: number, weekday: number): boolean {
  const [, , days, , week] = cron.fields;
  const byDay = cron.days.includes(day);
  const byWeek = cron.weekdays.includes(weekday);
  return days.startsWith("*") || week.startsWith("*") ? byDay && byWeek : byDay || byWeek;
}

/** The next times it runs, in UTC or by the clock of this computer. */
export function nextRuns(cron: Cron, howMany: number, utc: boolean, from = new Date()): Date[] {
  const get = utc
    ? { y: from.getUTCFullYear(), m: from.getUTCMonth(), d: from.getUTCDate() }
    : { y: from.getFullYear(), m: from.getMonth(), d: from.getDate() };
  const make = (y: number, m: number, d: number, h: number, min: number): Date => (utc ? new Date(Date.UTC(y, m, d, h, min)) : new Date(y, m, d, h, min));
  const out: Date[] = [];
  // Every date comes back within 8 years: 29 February skips 2100.
  for (let ahead = 0; ahead < 366 * 8 && out.length < howMany; ahead++) {
    const noon = new Date(Date.UTC(get.y, get.m, get.d + ahead, 12));
    const [y, m, d] = [noon.getUTCFullYear(), noon.getUTCMonth(), noon.getUTCDate()];
    if (!cron.months.includes(m + 1) || !isDay(cron, d, noon.getUTCDay())) continue;
    for (const hour of cron.hours) {
      for (const minute of cron.minutes) {
        const at = make(y, m, d, hour, minute);
        if (at > from && out.length < howMany && last(out)?.getTime() !== at.getTime()) out.push(at);
      }
    }
  }
  return out;
}

const two = (n: number): string => String(n).padStart(2, "0");
const listed = (items: readonly string[]): string => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${last(items)}`);
const every = (field: string): number | null => (/^\*\/\d+$/.test(field) ? Number(field.slice(2)) : null);

/** In words: `At 03:00, on Monday`. */
export function describe(cron: Cron): string {
  const [minute, hour, day, month, week] = cron.fields;
  const step = every(minute);
  let when: string;
  if (cron.minutes.length <= 3 && cron.hours.length <= 4 && cron.minutes.length * cron.hours.length <= 6 && !hour.startsWith("*")) {
    when = `At ${listed(cron.hours.flatMap((h) => cron.minutes.map((m) => `${two(h)}:${two(m)}`)))}`;
  } else {
    when = minute === "*" ? "Every minute" : step ? (step === 1 ? "Every minute" : `Every ${step} minutes`) : minute === "0" ? "" : `At minute ${listed(cron.minutes.map(String))}`;
    const hours = every(hour);
    if (hour === "*") when ||= "Every hour";
    else if (hours) when = when ? `${when}, every ${hours} hours` : `Every ${hours} hours`;
    else if (/^\d+-\d+$/.test(hour)) when = `${when || "Every hour"}, from ${two(cron.hours[0]!)} to ${two(last(cron.hours)!)}`;
    else when = `${when || "On the hour"}, at ${listed(cron.hours.map(two))}`;
    if (hour === "*" && minute !== "*" && !step && minute !== "0") when += " of every hour";
  }
  const names = cron.weekdays.map((d) => WEEKDAYS[d]!);
  const onWeek = week.startsWith("*") ? "" : cron.weekdays.join() === "1,2,3,4,5" ? "from Monday to Friday" : cron.weekdays.join() === "0,6" ? "on Saturday and Sunday" : `on ${listed(names)}`;
  const onDay = every(day) ? `every ${every(day)} days from the first of the month` : day.startsWith("*") ? "" : `on day ${listed(cron.days.map(String))} of the month`;
  const days = [onDay, onWeek].filter(Boolean).join(day.startsWith("*") || week.startsWith("*") ? " " : " or ");
  const months = month === "*" ? "" : `in ${listed(cron.months.map((m) => MONTHS[m - 1]!))}`;
  return [when, days || (cron.hours.length <= 4 && !hour.startsWith("*") ? "every day" : ""), months].filter(Boolean).join(", ");
}

const SHORT: Record<string, string> = {
  "* * * * *": "->everyMinute()",
  "*/2 * * * *": "->everyTwoMinutes()",
  "*/3 * * * *": "->everyThreeMinutes()",
  "*/4 * * * *": "->everyFourMinutes()",
  "*/5 * * * *": "->everyFiveMinutes()",
  "*/10 * * * *": "->everyTenMinutes()",
  "*/15 * * * *": "->everyFifteenMinutes()",
  "*/30 * * * *": "->everyThirtyMinutes()",
  "0 * * * *": "->hourly()",
  "0 */2 * * *": "->everyTwoHours()",
  "0 */3 * * *": "->everyThreeHours()",
  "0 */4 * * *": "->everyFourHours()",
  "0 */6 * * *": "->everySixHours()",
  "0 0 * * *": "->daily()",
  "0 0 * * 0": "->weekly()",
  "0 0 1 * *": "->monthly()",
  "0 0 1 1 *": "->yearly()",
};

/** The artisan command at the end of a line of crontab, or nothing. */
export function commandOf(text: string): string | null {
  const found = /\bartisan\s+((?:(?!\s*\d?>)[^|&;])+)/.exec(text)?.[1]?.trim();
  // That one only starts the others.
  return found && found !== "schedule:run" ? found : null;
}

/** The same in `routes/console.php`. */
export function toLaravel(cron: Cron, command = "your:command"): string {
  const [minute, hour, day, month, week] = cron.fields;
  const line = cron.fields.join(" ");
  const plain = /^\d+$/;
  let when = SHORT[line];
  if (!when && plain.test(minute) && plain.test(hour) && month === "*") {
    const at = `'${Number(hour)}:${two(Number(minute))}'`;
    if (day === "*" && week === "*") when = `->dailyAt(${at})`;
    else if (day === "*" && week === "1-5") when = `->weekdays()->at(${at})`;
    else if (day === "*" && plain.test(week)) when = `->weeklyOn(${week}, ${at})`;
    else if (plain.test(day) && week === "*") when = `->monthlyOn(${day}, ${at})`;
  }
  if (!when && plain.test(minute) && line.endsWith(" * * * *")) when = `->hourlyAt(${Number(minute)})`;
  return `Schedule::command('${command.replace(/'/g, "\\'")}')${when ?? `->cron('${line}')`};`;
}
