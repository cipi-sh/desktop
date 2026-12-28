import type { TerminalCommand } from "@/ipc/types";

/** Whose `php` a new terminal runs. `unknown` is a shell that couldn't be asked. */
export type TerminalPhp = "cipi" | "other" | "missing" | "unknown";

export function terminalPhp(commands: TerminalCommand[] | null): TerminalPhp {
  const php = commands?.find((c) => c.name === "php");
  if (!php) return "unknown";
  if (php.cipi) return "cipi";
  return php.path ? "other" : "missing";
}

/** Another program's `command`, when that is what a new terminal runs. */
export function otherProgram(commands: TerminalCommand[] | null, command: string): string | null {
  const found = commands?.find((c) => c.name === command);
  return found && !found.cipi ? found.path : null;
}
