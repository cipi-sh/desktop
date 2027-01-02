import type { Draft, Field, Reach, Server } from "./api";

/** A word as a terminal reads it back. */
const quoted = (word: string): string => (/^[\w@%+=:,./~${}-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`);

/** A command as one writes it in a terminal. */
export const commandLine = (command: string, args: readonly string[]): string => [command, ...args].map(quoted).join(" ");

/** What a server is, in one line. */
export const what = (reach: Reach): string => (reach.kind === "address" ? reach.url : commandLine(reach.command, reach.args));

/** The words of a command, or `null` when a quote is left open. */
export function splitLine(line: string): string[] | null {
  const words: string[] = [];
  let word = "";
  let started = false;
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i] ?? "";
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && /["\\$`]/.test(line[i + 1] ?? "")) word += line[++i];
      else word += c;
    } else if (c === "'" || c === '"') [quote, started] = [c, true];
    else if (c === "\\" && i + 1 < line.length) [word, started] = [word + line[++i], true];
    else if (/\s/.test(c)) {
      if (started || word) words.push(word);
      [word, started] = ["", false];
    } else word += c;
  }
  if (quote) return null;
  if (started || word) words.push(word);
  return words;
}

export const fieldsOf = (draft: Draft): Field[] => (draft.kind === "address" ? draft.headers : draft.env);

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export type Tone = "ok" | "warn" | "bad" | "idle";
/** How a server is, in a few words. */
export function stateOf(server: Server): { tone: Tone; text: string } {
  if (!server.allowed) return { tone: "warn", text: "Waits for your yes" };
  if (server.hidden) return { tone: "idle", text: "This project has its own with the same name" };
  if (!server.on) return { tone: "idle", text: server.from === "everywhere" ? "Off" : "Turned off" };
  if (server.missing.length) return { tone: "warn", text: `Needs ${server.missing.join(", ")}` };
  if (server.offer) {
    const tools = server.offer.tools.length;
    return { tone: "ok", text: tools ? plural(tools, "tool") : "Works, without tools" };
  }
  return { tone: "idle", text: "Not tried yet" };
}

/** What each assistant does with a server. Only Claude Code can stop to ask. */
export function whoUses(server: Pick<Server, "free" | "offer">): { name: string; gets: boolean; how: string }[] {
  const looks = server.offer?.tools.filter((t) => t.looks).length ?? 0;
  const only = looks ? `Uses ${looks === 1 ? "the one tool" : `the ${looks} tools`} that only read` : "Goes without: it cannot ask";
  if (server.free) {
    return [
      { name: "Claude Code", gets: true, how: "Uses it on its own" },
      { name: "Codex", gets: true, how: looks ? "Uses it on its own. In Plan and Ask, only what reads" : "Uses it on its own when it may change files" },
      { name: "Cursor", gets: true, how: "Uses it on its own when it may change files" },
    ];
  }
  return [
    { name: "Claude Code", gets: true, how: "Asks you before each use" },
    { name: "Codex", gets: looks > 0, how: only },
    { name: "Cursor", gets: false, how: "Goes without: it cannot ask" },
  ];
}

export function ago(time: number, now = Date.now()): string {
  const minutes = Math.round((now - time) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  if (minutes < 1440) return plural(Math.round(minutes / 60), "hour") + " ago";
  return plural(Math.round(minutes / 1440), "day") + " ago";
}
