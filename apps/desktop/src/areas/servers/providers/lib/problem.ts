/** An error of the core as the screens need it. */
export interface Problem {
  code: string;
  message: string;
}

export function problemOf(error: unknown): Problem {
  const code = (error as { code?: unknown } | null)?.code;
  return {
    code: typeof code === "string" ? code : "internal",
    message: error instanceof Error ? error.message : String(error),
  };
}

/** Whether it is about this computer (PHP, the package) and not the provider. */
export const isLocal = (problem: Problem): boolean =>
  ["not_bundled", "no_php", "stopped", "secret", "io", "internal"].includes(problem.code);
