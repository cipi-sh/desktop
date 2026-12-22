import { flag } from "../../lib/format";

/** An app as `GET /apps/:app` tells it. Older servers say less, so all but the
 *  name may be missing. */
export interface App {
  app: string;
  domain?: string;
  aliases?: string[];
  env?: string;
  user?: string;
  php?: string;
  repository?: string;
  branch?: string;
  framework?: string;
  suspended?: boolean;
  preview_of?: string | null;
  [key: string]: unknown;
}

const FRAMEWORKS: Record<string, string> = {
  "laravel-rust": "Laravel Rust",
  "laravel-go": "Laravel Go",
  symfony: "Symfony",
  wordpress: "WordPress",
};

export type AppType = "laravel" | "node" | "custom" | "laravel-rust" | "laravel-go" | "symfony" | "wordpress";

export const isNode = (app: App): boolean => flag(app.node);
export const isLaravel = (app: App): boolean => !flag(app.custom) && !isNode(app);
export const previewOf = (app: App): string | null => app.preview_of || null;

/** What the app is, for its name and for everything that differs by type. */
export function appType(app: App): AppType {
  if (app.framework && app.framework in FRAMEWORKS) return app.framework as AppType;
  if (isNode(app)) return "node";
  return flag(app.custom) ? "custom" : "laravel";
}

export function typeLabel(app: App): string {
  const type = appType(app);
  return FRAMEWORKS[type] ?? (type === "node" ? "Node" : type === "custom" ? "Custom PHP" : "Laravel");
}

export function isOctane(app: App): boolean {
  const octane = app.octane;
  return octane === true || (typeof octane === "string" && !["", "false", "0", "null", "none"].includes(octane.toLowerCase()));
}

/** Made of releases from a repository, with a `.env` shared between them. */
export const hasReleases = (app: App): boolean => appType(app) !== "custom";
