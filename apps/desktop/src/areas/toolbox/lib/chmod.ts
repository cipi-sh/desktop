/** Permissions of Unix, as three digits and as `ls` shows them. */
export interface Mode {
  /** Owner, group, others: read 4, write 2, execute 1. */
  digits: [number, number, number];
}

export function readMode(text: string): Mode | null {
  const clean = text.trim();
  const octal = /^0?([0-7])([0-7])([0-7])$/.exec(clean);
  if (octal) return { digits: [Number(octal[1]), Number(octal[2]), Number(octal[3])] };
  const letters = /^[-dlbcps]?((?:[r-][w-][xsStT-]){3})[@+.]?$/.exec(clean)?.[1];
  if (!letters) return null;
  const digit = (part: string): number => (part[0] === "r" ? 4 : 0) + (part[1] === "w" ? 2 : 0) + (/[xst]/.test(part[2] ?? "") ? 1 : 0);
  return { digits: [digit(letters.slice(0, 3)), digit(letters.slice(3, 6)), digit(letters.slice(6))] };
}

export const octal = (mode: Mode): string => mode.digits.join("");
export const letters = (mode: Mode): string => mode.digits.map((d) => `${d & 4 ? "r" : "-"}${d & 2 ? "w" : "-"}${d & 1 ? "x" : "-"}`).join("");

/** What to think of it for the files of a web application. */
export function advice(mode: Mode): { tone: "ok" | "warn" | "bad"; text: string } {
  const [owner, group, others] = mode.digits;
  if (others & 2) return { tone: "bad", text: "Anybody on the server can change it. The user PHP runs as should own the file instead." };
  if (!(owner & 4)) return { tone: "warn", text: "Its own owner cannot read it." };
  if (others & 4 && !(others & 1) && !(group & 2)) return { tone: "ok", text: "Right for files. A .env should be 600 or 640, since anybody on the server can read this." };
  if (others === 0) return { tone: "ok", text: "Others cannot read it: right for a .env, a key or storage." };
  if (others & 1) return { tone: "ok", text: "Right for folders, which need x to be entered, and for programs." };
  return { tone: "ok", text: "Others can read it and not change it." };
}
