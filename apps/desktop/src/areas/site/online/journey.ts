/** How far the work on a site is from being online, and what moves it on. */
import type { Summary } from "@/areas/git/api";
import type { Standing } from "@/areas/git/lib/standing";
import type { Target } from "@/areas/git/lib/targets";

export type StopId = "here" | "remote" | "online";
export interface Stop {
  id: StopId;
  name: string;
  /** Where the code is at this stop. */
  text: string;
  state: "ok" | "behind" | "unknown";
}
/** The one thing to do next. */
export interface Next {
  do: "commit" | "push" | "pull" | "publish" | "deploy" | "branch" | "nothing" | "conflict";
  title: string;
  text: string;
}

const many = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

export function stopsOf(s: Summary, target: Target | null, standing: Standing | null): Stop[] {
  const waiting = s.upstream ? s.ahead : s.unpublished;
  return [
    {
      id: "here", name: "On this computer", state: s.changes || s.conflicts ? "behind" : "ok",
      text: s.conflicts ? `${many(s.conflicts, "file")} in conflict` : s.changes ? `${s.changes}${s.more ? "+" : ""} changed ${s.changes === 1 ? "file" : "files"} not committed` : "Everything is committed",
    },
    {
      id: "remote", name: hostOf(s), state: !s.upstream || waiting || s.behind ? "behind" : "ok",
      text: !s.upstream ? `${s.branch ?? "This branch"} is not there yet` : waiting && s.behind ? `${many(waiting, "commit")} to push, ${s.behind} to bring here` : waiting ? `${many(waiting, "commit")} to push` : s.behind ? `${many(s.behind, "commit")} to bring here` : "It has all of your commits",
    },
    {
      id: "online", name: target ? `${target.app} on ${target.server.name}` : "Online", state: !target || target.problem ? "unknown" : standing?.behind ? "behind" : "ok",
      text: !target ? "No app is built from it" : target.problem ? "What is online is not known" : target.live ? (standing?.behind ? `Serves an older commit: ${target.live.subject}` : "Serves the newest commit of its branch") : "Never deployed",
    },
  ];
}
function hostOf(s: Summary): string {
  const at = s.remotes[0]?.normalized.split("/")[0] ?? "";
  return { "github.com": "On GitHub", "gitlab.com": "On GitLab", "bitbucket.org": "On Bitbucket" }[at] ?? (at ? `On ${at}` : "On the remote");
}

export function nextOf(s: Summary, target: Target | null, standing: Standing | null): Next {
  if (s.conflicts || s.operation) return { do: "conflict", title: "Finish what Git is in the middle of", text: "There are conflicts to put right first." };
  if (s.changes) return { do: "commit", title: `Commit ${s.changes === 1 ? "the changed file" : `the ${s.changes}${s.more ? "+" : ""} changed files`}`, text: "A server only gets what is committed." };
  if (!s.upstream) return { do: "publish", title: `Publish ${s.branch ?? "the branch"}`, text: "It is only on this computer." };
  if (s.behind) return { do: "pull", title: `Bring ${many(s.behind, "commit")} here`, text: "Somebody else pushed. Take their work in before you push yours." };
  if (s.ahead) return { do: "push", title: `Push ${many(s.ahead, "commit")}`, text: "The server gets the code from there." };
  if (target && s.branch && target.branch && target.branch !== s.branch) {
    return { do: "branch", title: `Bring ${s.branch} into ${target.branch}`, text: `${target.app} follows ${target.branch}, and you are on ${s.branch}.` };
  }
  if (target && standing?.behind) return { do: "deploy", title: `Deploy ${target.app}`, text: target.live ? "The newest commits are ready to go live." : "It goes live for the first time." };
  return { do: "nothing", title: "What is online is what you have here", text: "There is nothing to send." };
}
