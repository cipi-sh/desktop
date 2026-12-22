import { date, flag, str } from "../../lib/format";

/** A database linked to an app with `cipi db link`. */
export interface LinkedDatabase {
  name: string;
  engine?: string;
}

/** An app as `GET /apps` and `GET /apps/:app` tell it. Older servers say less,
 *  so all but the name may be missing. */
export interface App {
  app: string;
  domain?: string;
  aliases?: string[];
  env?: string;
  user?: string;
  php?: string;
  engine?: string | null;
  repository?: string;
  branch?: string;
  framework?: string;
  node_mode?: string | null;
  node_version?: string | number | null;
  suspended?: boolean;
  force_https?: boolean;
  basic_auth?: boolean;
  octane?: string | boolean | null;
  octane_port?: number | null;
  preview_of?: string | null;
  public_repository?: boolean;
  webhook_auto?: boolean;
  shared_dirs?: string[] | string | null;
  switch?: "bluegreen" | "recreate" | null;
  databases?: LinkedDatabase[];
  redirect?: { to?: string; code?: number; enabled?: boolean; keep_path?: boolean } | null;
  www_redirect?: string | null;
  created_at?: string;
  [key: string]: unknown;
}

export const APP_TYPES = {
  laravel: "Laravel",
  "laravel-rust": "Laravel Rust",
  "laravel-go": "Laravel Go",
  symfony: "Symfony",
  wordpress: "WordPress",
  node: "Node",
  custom: "Custom PHP",
} as const;

export type AppType = keyof typeof APP_TYPES;

const FRAMEWORKS: readonly string[] = ["laravel-rust", "laravel-go", "symfony", "wordpress"];

export const isNode = (app: App): boolean => flag(app.node);

/** Older servers list apps without `custom`; there, only a custom app has no
 *  engine of its own. */
export function isCustom(app: App): boolean {
  if (isNode(app)) return false;
  return "custom" in app ? flag(app.custom) : "engine" in app && !app.engine;
}
export const isLaravel = (app: App): boolean => !isCustom(app) && !isNode(app);
export const previewOf = (app: App): string | null => app.preview_of || null;

/** What the app is, for its name and for everything that differs by type. */
export function appType(app: App): AppType {
  if (app.framework && FRAMEWORKS.includes(app.framework)) return app.framework as AppType;
  if (isNode(app)) return "node";
  return isCustom(app) ? "custom" : "laravel";
}

export const typeLabel = (app: App): string => APP_TYPES[appType(app)];

const NODE_MODES: Record<string, string> = { spa: "SPA", static: "static", ssr: "SSR" };
export const nodeMode = (app: App): string => NODE_MODES[str(app.node_mode)] ?? str(app.node_mode);

/** The type, with the mode of a Node app: "Node SSR". */
export function kindLabel(app: App): string {
  return appType(app) === "node" ? ["Node", nodeMode(app)].filter(Boolean).join(" ") : typeLabel(app);
}

export function isOctane(app: App): boolean {
  const octane = app.octane;
  return octane === true || (typeof octane === "string" && !["", "false", "0", "null", "none"].includes(octane.toLowerCase()));
}

/** What runs it: "PHP 8.4", "Node 24", "Go". */
export function runtimeLabel(app: App): string {
  const type = appType(app);
  if (type === "laravel-rust") return "Rust";
  if (type === "laravel-go") return "Go";
  if (type === "node") return `Node ${str(app.node_version) || "default"}`;
  return app.php ? `PHP ${app.php}` : "PHP";
}

/** Made of releases from a repository, with a `.env` shared between them. */
export const hasReleases = (app: App): boolean => appType(app) !== "custom";

/** Something to deploy: only a custom app may be without a repository. */
export const canDeploy = (app: App): boolean => hasReleases(app) || !!app.repository;

/** A Node process, or a compiled binary, in front of which deploys switch. */
export const hasOwnServer = (app: App): boolean => isNode(app) && str(app.node_mode) === "ssr";

/** An app can be copied when it is not a copy itself, for these two types. */
export const canClone = (app: App): boolean => ["laravel", "custom"].includes(appType(app)) && previewOf(app) === null;

export const envOf = (app: App): string => str(app.env).trim() || "production";
export const isProduction = (app: App): boolean => envOf(app) === "production";

/** Where the app answers. A wildcard opens on its own domain. */
export function siteUrl(app: App): string {
  return `${flag(app.force_https) ? "https" : "http"}://${str(app.domain).replace("*.", "").replace(/^\.+/, "")}`;
}

/** The page of a repository, from the address it is cloned with. */
export function repositoryUrl(repository: string): string | null {
  const ssh = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)(?:\.git)?\/?$/.exec(repository);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  return /^https:\/\/[^\s@]+$/.test(repository) ? repository.replace(/\.git\/?$/, "") : null;
}

/** `acme/shop`: enough to recognise a repository. */
export const repositoryName = (repository: string): string => repository.replace(/\.git\/?$/, "").replace(/^.*?[:/]([^/:]+\/[^/]+)$/, "$1");

export function sharedDirs(app: App): string[] {
  const dirs = typeof app.shared_dirs === "string" ? app.shared_dirs.split(",") : (app.shared_dirs ?? []);
  return dirs.map((dir) => String(dir).trim()).filter(Boolean);
}

/** What every app of the type shares between releases already. */
export function sharedByType(type: AppType): string {
  if (type === "symfony") return "var/log and var/sessions";
  if (type === "wordpress") return "The uploads folder";
  return type === "node" || type === "custom" ? "" : "storage/";
}

const ENGINES: Record<string, string> = { pgsql: "PostgreSQL", mysql: "MySQL", mariadb: "MariaDB", valkey: "Valkey", meilisearch: "Meilisearch" };

/** A database server as `GET /dbs/engines` lists it. */
export interface Engine {
  engine: string;
  label?: string;
  /** What runs on MariaDB's port: MySQL, where it was switched to. */
  server?: string;
  status?: string;
  default?: boolean;
  port?: number | null;
  version?: string | null;
}

/** Cipi says `mariadb` for both servers of that port; the list says which. */
export function engineLabel(engine: string | null | undefined, engines: readonly Engine[] = []): string {
  if (!engine) return "";
  if (engine === "mariadb" && engines.find((e) => e.engine === "mariadb")?.server === "mysql") return "MySQL";
  return ENGINES[engine] ?? engine;
}

/** The last deploy of an app, from `GET /deploys/last`. */
export interface LastDeploy {
  result?: string;
  kind?: string;
  release?: string | number | null;
  duration?: number | null;
  finished_at?: string | null;
  trigger?: string | null;
  commit?: string | null;
  subject?: string | null;
}

/** Who started a deploy, for the end of a sentence. */
export function triggerLabel(trigger: string | null | undefined): string {
  const said: Record<string, string> = {
    webhook: "a Git push",
    panel: "the API",
    cli: "the command line",
    rollback: "a rollback",
    mcp: "an AI agent",
  };
  return trigger ? (said[trigger] ?? trigger) : "something outside Cipi";
}

export const finishedAt = (deploy: LastDeploy | null | undefined): number => date(deploy?.finished_at)?.getTime() ?? 0;
