/** Errors of the core as the screens need them: `src-tauri/src/areas/git.rs`
 *  puts what git said after the message and an empty line. */
export interface Problem {
  code: string;
  message: string;
  detail: string | null;
}

export function problemOf(error: unknown): Problem {
  const text = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: unknown } | null)?.code;
  const cut = text.indexOf("\n\n");
  const lines = cut < 0 ? [text, null] : [text.slice(0, cut), text.slice(cut + 2).trim() || null];
  return { code: typeof code === "string" ? code : "internal", message: lines[0] as string, detail: lines[1] };
}

/** Whether there is more to say than fits a toast: output of a hook, or what
 *  the remote answered. */
export function isLong(problem: Problem): boolean {
  return problem.detail !== null || problem.message.includes("\n") || problem.message.length > 160;
}
