/** How well `path` answers `query`, or null when it does not. The letters may
 *  be apart, but those at the start of a word or in the name count more. */
export function score(path: string, query: string): number | null {
  const wanted = query.toLowerCase().replace(/\s+/g, "");
  if (!wanted) return 0;
  const text = path.toLowerCase();
  const name = text.lastIndexOf("/") + 1;
  const whole = text.indexOf(wanted, name);
  if (whole >= 0) return 1000 - (whole - name) * 2 - (text.length - name) + (whole === name ? 200 : 0);
  let total = 0;
  let at = text.length;
  let last = -2;
  // From the end, so that the name is tried before the folders.
  for (let i = wanted.length - 1; i >= 0; i -= 1) {
    const found = text.lastIndexOf(wanted[i] ?? "", at - 1);
    if (found < 0) return null;
    const before = path[found - 1] ?? "/";
    const starts = /[/_.\-\s]/.test(before) || (/[a-z]/.test(before) && /[A-Z]/.test(path[found] ?? ""));
    total += (found >= name ? 12 : 2) + (found === last - 1 ? 10 : 0) + (starts ? 14 : 0);
    last = found;
    at = found;
  }
  return total - text.length / 10;
}

/** The paths that answer `query`, best first. What was opened last wins when
 *  nothing is asked. */
export function find(paths: readonly string[], query: string, recent: readonly string[] = [], limit = 60): string[] {
  const asked = query.replace(/:\d*$/, "").trim();
  if (!asked) return [...recent, ...paths.filter((p) => !recent.includes(p))].slice(0, limit);
  const found: { path: string; points: number }[] = [];
  for (const path of paths) {
    const points = score(path, asked);
    if (points !== null) found.push({ path, points: points + (recent.includes(path) ? 15 : 0) });
  }
  return found
    .sort((a, b) => b.points - a.points || a.path.length - b.path.length || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map((f) => f.path);
}

/** The line asked for after the name: `User.php:42`. */
export const lineIn = (query: string): number | null => Number(/:(\d+)$/.exec(query.trim())?.[1]) || null;

/** What answers `query` by its name, best first; all of it, in its order, when
 *  nothing is asked. */
export function rank<T>(all: readonly T[], query: string, name: (of: T) => string): T[] {
  if (!query.trim()) return [...all];
  return all
    .map((of) => ({ of, points: score(name(of), query) }))
    .filter((f): f is { of: T; points: number } => f.points !== null)
    .sort((a, b) => b.points - a.points)
    .map((f) => f.of);
}
