/** Lines of a log or of a command, and what their colour says. */
export type LineTone = "error" | "warn" | "ok" | "prompt" | "dim" | "";

export function lineTone(line: string): LineTone {
  const lower = line.toLowerCase();
  const start = line.trimStart();
  if (/\[error\]|\.error:|\berror:|fatal|\bfailed\b|critical|emergency|"\s5\d\d\s/.test(lower)) return "error";
  if (/\bwarn(ing)?\b/.test(lower)) return "warn";
  if (start.startsWith("✓") || start.startsWith("✔") || lower.includes("successfully") || / DONE$/.test(line)) return "ok";
  if (start.startsWith("$ ") || start.startsWith("→")) return "prompt";
  if (/^(#|--|task |➤)/.test(start)) return "dim";
  return "";
}

/** On the dark terminal surface, in both themes. */
export const LINE_CLASS: Record<LineTone, string> = {
  error: "text-[#FF8A80]",
  warn: "text-[#FFCB47]",
  ok: "text-[#A3E635]",
  prompt: "text-[#A3E635]",
  dim: "text-[#9AA69E]",
  "": "",
};

/** The lines holding every word of the filter, whatever the case. */
export function matching(lines: readonly string[], filter: string): string[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...lines];
  return lines.filter((line) => {
    const lower = line.toLowerCase();
    return words.every((word) => lower.includes(word));
  });
}
