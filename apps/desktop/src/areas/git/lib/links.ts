/** Pages of the hosting service for a repository, a branch or a commit. */
import type { Remote } from "../api";

type Service = "github" | "gitlab" | "bitbucket";

export interface Hosting {
  /** What to call it in "Open on …". */
  name: string;
  home: string;
  commit: (hash: string) => string;
  branch: (name: string) => string;
  /** The page that opens a pull request of a branch. */
  request: (branch: string, base: string | null) => string;
  file: (path: string, ref: string) => string;
  /** What a proposed change is called there. */
  requestName: "pull request" | "merge request";
}

const NAMES: Record<Service, string> = { github: "GitHub", gitlab: "GitLab", bitbucket: "Bitbucket" };

function serviceOf(host: string): Service | null {
  return (Object.keys(NAMES) as Service[]).find((s) => host === `${s}.com` || host === `${s}.org` || host.startsWith(`${s}.`)) ?? null;
}

/** Branch names keep their slashes in these addresses. */
const inPath = (text: string): string => text.split("/").map(encodeURIComponent).join("/");

/** Where a remote can be looked at in a browser, or null for a service whose
 *  addresses are not known (a bare server, a folder). */
export function hostingOf(remote: Remote | undefined): Hosting | null {
  if (!remote) return null;
  const [host, ...rest] = remote.normalized.split("/");
  const service = serviceOf(host);
  if (!service || rest.length < 2) return null;
  // The address as written keeps the capitals the comparable form loses.
  const path = remote.url.toLowerCase().lastIndexOf(rest.join("/"));
  const repo = path < 0 ? rest.join("/") : remote.url.slice(path, path + rest.join("/").length);
  const home = `https://${host}/${repo}`;
  const prefix = service === "gitlab" ? `${home}/-` : home;
  return {
    name: NAMES[service],
    home,
    requestName: service === "gitlab" ? "merge request" : "pull request",
    commit: (hash) => `${prefix}/${service === "bitbucket" ? "commits" : "commit"}/${hash}`,
    branch: (name) => `${prefix}/${service === "bitbucket" ? "branch" : "tree"}/${inPath(name)}`,
    file: (file, ref) => `${prefix}/${service === "bitbucket" ? "src" : "blob"}/${inPath(ref)}/${inPath(file)}`,
    request: (branch, base) => {
      const from = encodeURIComponent(branch);
      if (service === "github") return `${home}/compare/${base ? `${inPath(base)}...` : ""}${inPath(branch)}?expand=1`;
      if (service === "gitlab") return `${prefix}/merge_requests/new?merge_request%5Bsource_branch%5D=${from}`;
      return `${home}/pull-requests/new?source=${from}`;
    },
  };
}
