/** Sizes and times as people read them. */
export function bytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function millis(time: number): string {
  return time < 1000 ? `${time} ms` : `${(time / 1000).toFixed(time < 10_000 ? 2 : 1)} s`;
}

/** The last of a list. */
export const last = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

/** `1 package`, `3 packages`. */
export function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? error);
}
