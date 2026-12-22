/** How what a server serves compares with the branch it follows. */
import type { Branch } from "../api";
import type { Target } from "./targets";

export interface Standing {
  /** The colour of its square. */
  square: string;
  text: string;
  /** A deploy would change what is live. */
  behind: boolean;
}

/** The tip of a branch where servers get it from: the remote. */
export function remoteTip(branches: readonly Branch[], branch: string): string | null {
  const here = branches.find((b) => !b.remote && b.name === branch);
  const there = branches.find((b) => b.remote && b.name === (here?.upstream ?? `${b.remote}/${branch}`));
  if (there) return there.head;
  return here?.upstream && !here.gone && !here.ahead && !here.behind ? here.head : null;
}

const same = (a: string, b: string): boolean => a.startsWith(b) || b.startsWith(a);

export function standingOf(target: Target, branches: readonly Branch[]): Standing {
  if (target.problem) return { square: "bg-destructive", text: "Not known", behind: false };
  if (!target.live) return { square: "bg-faint/50", text: "Never deployed", behind: true };
  const tip = remoteTip(branches, target.branch);
  if (!tip) return { square: "bg-faint/50", text: `${target.branch} is not on the remote`, behind: false };
  return same(target.live.commit, tip)
    ? { square: "bg-live", text: "Up to date", behind: false }
    : { square: "bg-warning", text: "Behind its branch", behind: true };
}
