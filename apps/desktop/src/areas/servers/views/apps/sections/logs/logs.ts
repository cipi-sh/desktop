/** The logs of an app by kind, and what it means that one is not there. */
import type { AppType } from "../../app";

export interface LogFile {
  path: string;
  total_lines?: number;
  total_pages?: number;
  lines?: string[];
}
export interface LogReply {
  available_types?: string[];
  app_log?: string | null;
  files?: LogFile[];
  warnings?: string[];
}

const LABELS: Record<string, string> = {
  all: "All",
  app: "App",
  laravel: "Laravel",
  symfony: "Symfony",
  wordpress: "WordPress",
  node: "Node",
  rust: "Rust",
  go: "Go",
  nginx: "Nginx",
  php: "PHP-FPM",
  worker: "Workers",
  deploy: "Deploy",
};
const BY_TYPE: Record<AppType, string[]> = {
  laravel: ["laravel", "nginx", "php", "worker", "deploy"],
  symfony: ["symfony", "nginx", "php", "worker", "deploy"],
  wordpress: ["wordpress", "nginx", "php", "deploy"],
  node: ["node", "nginx", "deploy"],
  "laravel-rust": ["rust", "nginx", "worker", "deploy"],
  "laravel-go": ["go", "nginx", "worker", "deploy"],
  custom: ["nginx", "php", "deploy"],
};
const OWN: Partial<Record<AppType, string>> = { laravel: "laravel", symfony: "symfony", wordpress: "wordpress", node: "node", "laravel-rust": "rust", "laravel-go": "go" };
const LARAVEL_LOGS = "/shared/storage/logs/";

/** The log one opens first: the app's own. */
export const ownLog = (type: AppType, reply?: LogReply | null): string => (reply?.app_log && LABELS[reply.app_log] ? reply.app_log : (OWN[type] ?? "all"));

/** The app's own log first, all of them together last. */
export function kinds(type: AppType, reply?: LogReply | null): { value: string; label: string }[] {
  const said = (reply?.available_types ?? []).filter((t) => t !== "all" && LABELS[t]);
  const names = said.length ? said : BY_TYPE[type];
  const own = ownLog(type, reply);
  const order = own !== "all" ? [own, ...names.filter((n) => n !== own)] : names;
  return [...order, "all"].map((value) => ({ value, label: LABELS[value] }));
}

/** Laravel's log is among the others on a server that does not know the kind yet. */
export const laravelFiles = (files: readonly LogFile[]): LogFile[] => files.filter((f) => f.path.includes(LARAVEL_LOGS));

export const shortName = (path: string): string => path.split("/").pop() || path;

/** The lines of one file, or of every file after its name. */
export function linesOf(files: readonly LogFile[], path: string): string[] {
  const clean = (f: LogFile): string[] => (f.lines ?? []).filter((line) => typeof line === "string" && line !== "");
  const one = files.find((f) => f.path === path);
  if (one) return clean(one);
  if (files.length === 1) return clean(files[0]);
  return files.flatMap((f) => (clean(f).length ? [`# ${f.path}`, ...clean(f)] : []));
}

/** When a log that is not there appears. */
export function whyMissing(kind: string, app: string, own: string): string {
  const elsewhere: Record<string, string> = {
    laravel: " Laravel logs its own errors under Laravel.",
    symfony: " Symfony logs its own errors under Symfony.",
    wordpress: " WordPress logs its own under WordPress, once its debug log is on.",
  };
  switch (kind) {
    case "php":
      return `No PHP-FPM log yet. PHP writes one at the first error a request raises.${elsewhere[own] ?? ""}`;
    case "laravel":
      return "No Laravel log yet. Laravel writes storage/logs/laravel.log at its first entry.";
    case "symfony":
      return "No Symfony log yet. Symfony writes var/log/prod.log at its first entry, when Monolog writes to a file. An app that logs to stderr has its lines under PHP-FPM.";
    case "wordpress":
      return `No WordPress log yet. WordPress writes one only when asked: set WP_DEBUG=true and WP_DEBUG_LOG=/home/${app}/logs/wordpress.log in the app's environment. Until then its errors are under PHP-FPM.`;
    case "node":
      return "No Node log yet. It is what the app's process prints, from its first start.";
    case "rust":
    case "go":
      return "No log yet. It is what the app's process prints and writes under storage/logs, from its first start.";
    case "worker":
      return "No worker log: the app has no worker, or none has written yet.";
    case "deploy":
      return "No deploy log yet. The first deploy writes it.";
    default:
      return "No log file yet.";
  }
}
