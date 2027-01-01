/** `Object.hasOwn`, which older web views lack. */
export const has = (data: object, name: string): boolean => Object.prototype.hasOwnProperty.call(data, name);

/** Finds a value in an answer: `data.0.id`, `$.data[0].id`, `items[*].id`. */
export function stepsOf(path: string): string[] {
  const steps = path.trim().replace(/^\$\.?/, "").matchAll(/\[\s*(?:"([^"]*)"|'([^']*)'|([^\]]*?))\s*\]|([^.[\]]+)/g);
  return [...steps].map(([, a, b, c, d]) => a ?? b ?? c ?? d ?? "").filter((s) => s !== "");
}

export function valueAt(data: unknown, path: string): unknown {
  return walk(data, stepsOf(path));
}
function walk(data: unknown, [step, ...rest]: string[]): unknown {
  if (step === undefined) return data;
  if (data === null || typeof data !== "object") return undefined;
  if (step === "*") return (Array.isArray(data) ? data : Object.values(data)).map((v) => walk(v, rest));
  if (Array.isArray(data)) {
    const at = Number(step);
    return Number.isInteger(at) ? walk(data[at < 0 ? data.length + at : at], rest) : step === "length" ? walk(data.length, rest) : undefined;
  }
  return has(data, step) ? walk((data as Record<string, unknown>)[step], rest) : undefined;
}

export const shown = (value: unknown): string => (typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value));
