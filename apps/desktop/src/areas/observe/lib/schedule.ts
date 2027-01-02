/** What a site does by itself at its time: the scheduler of Laravel and of
 *  Symfony, and the cron of WordPress. The framework is asked for it, since
 *  only its code knows. */
import { describe as inWords, readCron } from "@/areas/toolbox/lib/cron";
import { runIn } from "@/areas/site/api";

import type { App, Taken } from "../api";

export interface Turn {
  /** What is done. */
  what: string;
  /** What who wrote it says of it. */
  about: string;
  /** When, in words and as it is written. */
  when: string;
  written: string;
  /** The next time, in milliseconds. */
  next: number | null;
  /** The command that does it now. */
  run: string[] | null;
}

export const HAS_SCHEDULE: readonly App[] = ["laravel", "symfony", "wordpress"];

const words = (expression: string): string => {
  try {
    return inWords(readCron(expression));
  } catch {
    return expression;
  }
};

interface LaravelTurn {
  expression: string;
  command: string;
  description: string | null;
  next_due_date: string | null;
  repeat_seconds: number | null;
}
/** `schedule:list --json`, or the lines of the versions before it. */
export function laravelTurns(text: string): Turn[] {
  const start = text.indexOf("[{");
  if (start >= 0) {
    const all = JSON.parse(text.slice(start, text.lastIndexOf("]") + 1)) as LaravelTurn[];
    return all.map((t) => ({
      what: t.command,
      about: t.description && t.description !== t.command ? t.description : "",
      when: t.repeat_seconds ? `Every ${t.repeat_seconds} seconds` : words(t.expression),
      written: t.expression,
      next: t.next_due_date ? Date.parse(t.next_due_date.replace(" ", "T").replace(" ", "")) || null : null,
      run: runLaravel(t.command),
    }));
  }
  return [...text.matchAll(/^\s*((?:\S+ +){4}\S+)\s+(.+?)\s*\.{2,}\s*(?:Has Mutex.*)?Next Due: .*$/gm)].map((m) => ({ what: m[2]!, about: "", when: words(m[1]!.replace(/ +/g, " ")), written: m[1]!.replace(/ +/g, " "), next: null, run: runLaravel(m[2]!) }));
}
/** A command of artisan runs by itself. A function in the code does not. */
const runLaravel = (command: string): string[] | null => {
  const found = /^(?:'?php'?|'[^']*php[^']*') '?artisan'? (.+)$/.exec(command)?.[1];
  return found && !/[|&;<>$`"']/.test(found) ? ["php", "artisan", ...found.split(/\s+/)] : null;
};

interface WordPressTurn {
  hook: string;
  next_run_gmt: string;
  recurrence: string;
}
export function wordpressTurns(text: string): Turn[] {
  const start = text.indexOf("[");
  if (start < 0) return [];
  return (JSON.parse(text.slice(start, text.lastIndexOf("]") + 1)) as WordPressTurn[]).map((t) => ({
    what: t.hook,
    about: "",
    when: t.recurrence === "Non-repeating" ? "Once" : `Every ${t.recurrence.replace(/^1 (?=\w)/, "")}`,
    written: "",
    next: Date.parse(`${t.next_run_gmt.replace(" ", "T")}Z`) || null,
    run: ["wp", "cron", "event", "run", t.hook],
  }));
}

/** `debug:scheduler` draws a table: the trigger, who provides it, the next run. */
export function symfonyTurns(text: string): Turn[] {
  const turns: Turn[] = [];
  let columns: [number, number][] = [];
  for (const line of text.split("\n")) {
    if (/^\s*-{3,}(\s+-{3,})+\s*$/.test(line)) {
      columns = [...line.matchAll(/-+/g)].map((m) => [m.index, m.index + m[0].length]);
      continue;
    }
    if (columns.length < 3 || !line.trim()) continue;
    const [trigger = "", provider = "", next = ""] = columns.map(([from], i) => line.slice(from, columns[i + 1]?.[0]).trim());
    if (/^(Trigger|Message)$/.test(trigger)) continue;
    const last = turns[turns.length - 1];
    if (!trigger && last) {
      last.what += provider;
      continue;
    }
    turns.push({ what: provider, about: "", when: words(trigger), written: trigger, next: Date.parse(next) || null, run: null });
  }
  return turns;
}

const ASK: Partial<Record<App, string[]>> = {
  laravel: ["php", "artisan", "schedule:list", "--json"],
  symfony: ["php", "bin/console", "debug:scheduler"],
  wordpress: ["wp", "cron", "event", "list", "--format=json", "--fields=hook,next_run_gmt,recurrence"],
};

async function saying(site: string, command: string[]): Promise<{ text: string; code: number }> {
  const lines: string[] = [];
  const code = await runIn(site, crypto.randomUUID(), command, (l) => lines.push(l));
  return { code, text: lines.join("\n") };
}

/** Without the colours of a terminal. */
// eslint-disable-next-line no-control-regex
const plain = (text: string): string => text.replace(/\u001b\[[\d;]*m/g, "");

export async function scheduleOf(site: string, app: App): Promise<{ turns: Turn[]; note: string }> {
  const command = ASK[app];
  if (!command) return { turns: [], note: "" };
  let { text, code } = await saying(site, command);
  if (app === "laravel" && code !== 0 && /--json/.test(text)) ({ text, code } = await saying(site, command.slice(0, 3)));
  text = plain(text);
  if (app === "symfony" && /not defined|did you mean/i.test(text)) return { turns: [], note: "It does not have the scheduler of Symfony. “composer require symfony/scheduler” adds it." };
  if (code !== 0) throw new Error(text.trim().split("\n").slice(-6).join("\n") || "The site did not answer.");
  const turns = app === "laravel" ? laravelTurns(text) : app === "symfony" ? symfonyTurns(text) : wordpressTurns(text);
  return { turns: turns.sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || a.what.localeCompare(b.what)), note: "" };
}

const RUNS = /schedule:work|messenger:consume/;
/** Who starts them at their time. WordPress does when somebody visits it. */
export const runnerOf = (site: string, taken: readonly Taken[]): Taken | null => taken.find((t) => t.site === site && RUNS.test(t.name)) ?? null;
export const RUNNER: Partial<Record<App, string>> = { laravel: "php artisan schedule:work", symfony: "php bin/console messenger:consume scheduler_default -vv" };
