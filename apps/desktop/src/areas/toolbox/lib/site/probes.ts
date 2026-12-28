import type { Exchange } from "../../api";
import { header } from "./page";

/** Files that must not be on the web, and how to tell them from a page that a
 *  site answers to every address. */
export const EXPOSED: readonly { path: string; what: string; is: (body: string) => boolean }[] = [
  { path: "/.env", what: "the environment file, with its passwords", is: (b) => /^\s*(export\s+)?[A-Z][A-Z0-9_]*\s*=/m.test(b) && !/<html/i.test(b) },
  { path: "/.git/HEAD", what: "the Git repository, with all its history", is: (b) => /^(ref: refs\/|[0-9a-f]{40}\s*$)/.test(b) },
  { path: "/storage/logs/laravel.log", what: "the log of the application", is: (b) => /^\[\d{4}-\d{2}-\d{2}[ T]/m.test(b) && !/<html/i.test(b) },
  { path: "/phpinfo.php", what: "the configuration of PHP", is: (b) => /phpinfo\(\)|<h1 class="p">PHP Version/i.test(b) },
  { path: "/_ignition/health-check", what: "Ignition, which is on only in debug mode", is: (b) => /"can_execute_commands"/.test(b) },
  { path: "/telescope", what: "Laravel Telescope, with every request", is: (b) => /<title>[^<]*Telescope/i.test(b) },
  { path: "/composer.lock", what: "the versions of every package", is: (b) => /"content-hash"/.test(b) },
  { path: "/.DS_Store", what: "the names of the files in the folder", is: (b) => b.includes("Bud1") },
  { path: "/docker-compose.yml", what: "how the services are run", is: (b) => /^services:/m.test(b) },
  { path: "/wp-config.php.bak", what: "a copy of the configuration of WordPress", is: (b) => /DB_PASSWORD/.test(b) },
];

/** What was asked beside the page. A request that failed is null. */
export interface Probes {
  /** The page over plain HTTP, without following. Undefined when not asked. */
  plain?: Exchange | null;
  robots: Exchange | null;
  sitemap: Exchange | null;
  securityTxt: Exchange | null;
  favicon: Exchange | null;
  /** The picture of `og:image`. Undefined when the page names none. */
  shareImage?: Exchange | null;
  /** Some scripts and styles of the site itself. */
  assets: { url: string; answer: Exchange }[];
  /** The paths of [`EXPOSED`] that gave what they must not. */
  exposed: { path: string; what: string }[];
}

export const NO_PROBES: Probes = { robots: null, sitemap: null, securityTxt: null, favicon: null, assets: [], exposed: [] };

/** Whether an answer is the file that was asked, and not a page for all. */
export function isFile(answer: Exchange | null | undefined, html = false): answer is Exchange {
  if (!answer || answer.status !== 200) return false;
  return html || !(header(answer, "content-type") ?? "").toLowerCase().includes("text/html");
}
