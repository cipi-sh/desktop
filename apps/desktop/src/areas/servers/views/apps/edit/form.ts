import { str } from "../../../lib/format";
import { appType, envOf, hasOwnServer, isLaravel, isNode, sharedDirs, type App } from "../app";
import type { NodeMode } from "../create/form";
import { branchProblem, directories, directoriesProblem, domainProblem, environmentProblem, pathProblem, repositoryProblem } from "../rules";

/** What `GET /apps/:app/node` says of a Node app. */
export interface NodeInfo {
  mode?: string;
  framework?: string;
  version?: string | null;
  build?: string | null;
  start?: string | null;
  output?: string | null;
  health_path?: string | null;
}

/** What can be changed about an app that exists. */
export interface EditForm {
  domain: string;
  repository: string;
  isPublic: boolean;
  branch: string;
  env: string;
  php: string;
  /** Empty for the server's own. */
  nodeVersion: string;
  mode: NodeMode;
  build: string;
  start: string;
  output: string;
  health: string;
  sharedDirs: string;
  switchBy: "bluegreen" | "recreate";
}

export const editOf = (app: App, node: NodeInfo | null): EditForm => ({
  domain: str(app.domain),
  repository: str(app.repository),
  isPublic: app.public_repository === true,
  branch: str(app.branch),
  env: envOf(app),
  php: str(app.php),
  nodeVersion: str(app.node_version),
  mode: (str(app.node_mode) || "spa") as NodeMode,
  build: str(node?.build),
  start: str(node?.start),
  output: str(node?.output),
  health: str(node?.health_path),
  sharedDirs: sharedDirs(app).join("\n"),
  switchBy: app.switch === "recreate" ? "recreate" : "bluegreen",
});

/** Which of them the app has; an older server does not say the last two, and
 *  would refuse them. */
export const editable = (app: App) => ({
  php: !isNode(app),
  node: isNode(app),
  nodePin: isLaravel(app) && appType(app) === "laravel",
  sharedDirs: appType(app) !== "custom" && "shared_dirs" in app,
  switchBy: hasOwnServer(app) && !!app.switch,
});

/** The body of `PUT /apps/:app`: only what is not as it was. */
export function changes(app: App, node: NodeInfo | null, form: EditForm): Record<string, unknown> {
  const was = editOf(app, node);
  const can = editable(app);
  const body: Record<string, unknown> = {};
  const text = (key: keyof EditForm, name: string): void => {
    const now = str(form[key]);
    if (now !== was[key] && now !== "") body[name] = now;
  };
  text("domain", "domain");
  if (body.domain) body.domain = String(body.domain).toLowerCase();
  if (body.domain === was.domain.toLowerCase()) delete body.domain;
  text("env", "env");
  if (form.branch.trim() !== was.branch) body.branch = form.branch.trim();
  if (form.repository.trim() !== was.repository) body.repository = form.repository.trim();
  if (form.isPublic !== was.isPublic || (form.isPublic && "repository" in body)) body.public = form.isPublic;
  if (can.php) text("php", "php");
  if ((can.node || can.nodePin) && form.nodeVersion !== was.nodeVersion) body.node_version = form.nodeVersion || "default";
  if (can.node) {
    if (form.mode !== was.mode) body.node = form.mode;
    text("build", "build");
    if (form.mode === "ssr") {
      text("start", "start");
      text("health", "health_path");
    } else text("output", "output");
  }
  if (can.sharedDirs) {
    const dirs = directories(form.sharedDirs);
    if (dirs.join("\n") !== sharedDirs(app).join("\n")) body.shared_dirs = dirs;
  }
  if (can.switchBy && form.mode === "ssr" && form.switchBy !== was.switchBy) body.switch = form.switchBy;
  return body;
}

export type EditProblems = Partial<Record<keyof EditForm, string>>;

/** What stops it; what was there already is never a problem. */
export function editProblems(app: App, form: EditForm, others: readonly App[]): EditProblems {
  const was = editOf(app, null);
  const owners: Record<string, string> = {};
  for (const other of others) if (other.app !== app.app) for (const domain of [other.domain, ...(other.aliases ?? [])]) if (domain) owners[domain.toLowerCase()] = other.app;
  const found: Partial<Record<keyof EditForm, string | null>> = {
    domain: form.domain === was.domain ? null : domainProblem(form.domain, owners),
    repository: form.isPublic && form.repository.trim() === "" ? "A public repository needs its address." : form.repository === was.repository && form.isPublic === was.isPublic ? null : repositoryProblem(form.repository, form.isPublic),
    branch: form.branch === was.branch ? null : branchProblem(form.branch),
    env: form.env === was.env ? null : environmentProblem(form.env),
    health: isNode(app) && form.mode === "ssr" ? pathProblem(form.health) : null,
    sharedDirs: editable(app).sharedDirs ? directoriesProblem(form.sharedDirs) : null,
  };
  return Object.fromEntries(Object.entries(found).filter(([, problem]) => problem)) as EditProblems;
}

/** What follows from a change, to know before it is made. */
export function consequences(app: App, body: Record<string, unknown>): string[] {
  const list: string[] = [];
  if (body.domain) list.push(`${str(app.domain)} stays as an alias. The certificate of ${str(body.domain)} needs its DNS to point here.`);
  if ("repository" in body && body.repository) list.push(body.public ? "The deploy key and the webhook of the old repository go away." : "A new deploy key and webhook are made for the new repository.");
  if (body.php) list.push(`The site moves to PHP ${str(body.php)} at once, without a deploy.`);
  const later = ["branch", "node", "build", "start", "output", "node_version", "shared_dirs", "switch"].some((key) => key in body);
  if (later || "repository" in body) list.push("The rest takes effect with the next deploy.");
  return list;
}

/** A name and a domain for a copy that no other app has. */
export function copyOf(app: App, all: readonly App[]): { name: string; domain: string } {
  const domain = str(app.domain).replace(/^\*\./, "");
  const names = new Set(all.map((other) => other.app));
  const domains = new Set(all.flatMap((other) => [str(other.domain), ...(other.aliases ?? [])]));
  const words = ["staging", "test", "copy", ...Array.from({ length: 20 }, (_, i) => `copy${i + 2}`)];
  const made = words.map((word) => ({ name: `${app.app.slice(0, 32 - word.length)}${word}`, domain: `${word}.${domain}` }));
  return made.find((one) => !names.has(one.name) && !domains.has(one.domain)) ?? { name: "", domain: "" };
}
