import type { AppType } from "../app";

/** The commands one runs most, a click away. Each list can be changed, and is
 *  kept on this computer. */
export type Kind = "artisan" | AppType;

export const PRESETS: Record<Kind, readonly string[]> = {
  artisan: ["about", "migrate:status", "migrate --force", "optimize", "optimize:clear", "cache:clear", "config:cache", "queue:restart", "schedule:list", "storage:link"],
  laravel: ["composer install --no-dev --no-interaction", "composer dump-autoload --optimize", "npm ci", "npm run build", "ls -al", "du -sh ."],
  wordpress: ["wp core version", "wp plugin list", "wp theme list", "wp cache flush", "wp rewrite flush", "wp cron event list", "wp core verify-checksums", "wp db check", "composer install --no-dev --no-interaction", "du -sh ."],
  symfony: ["php bin/console about", "php bin/console cache:clear", "php bin/console cache:warmup", "php bin/console doctrine:migrations:status", "php bin/console doctrine:migrations:migrate --no-interaction", "php bin/console messenger:stats", "php bin/console debug:router", "composer install --no-dev --no-interaction", "npm ci", "npm run build", "du -sh ."],
  "laravel-rust": ["npm ci", "npm run build", "ls -al bin", "du -sh ."],
  "laravel-go": ["npm ci", "npm run build", "ls -al bin", "du -sh ."],
  node: ["npm ci", "npm run build", "npm ls --depth=0", "node --version", "du -sh ."],
  custom: ["ls -al", "du -sh .", "git status", "composer install --no-dev --no-interaction", "php -v"],
};
export const EXAMPLES: Record<Kind, string> = {
  artisan: "horizon:terminate",
  laravel: "composer show --outdated",
  wordpress: "wp plugin update --all",
  symfony: "php bin/console debug:container",
  "laravel-rust": "npm run build",
  "laravel-go": "npm run build",
  node: "npm outdated",
  custom: "composer show --outdated",
};
export const MAX_PRESETS = 40;

/** What is typed, without the part the server puts in front itself. */
export const clean = (kind: Kind, command: string): string => {
  const line = command.trim().replace(/\s+/g, " ");
  return kind === "artisan" ? line.replace(/^(php )?artisan /, "") : line;
};

/** Why the server would refuse it: it runs one program, without a shell and
 *  without anybody to answer its questions. */
export function commandProblem(kind: Kind, command: string, allowed: readonly string[] = []): string | null {
  if (command === "") return null;
  if (/[;&|`$()<>\\\n]/.test(command)) return "One command at a time, without pipes, redirects or variables.";
  const [program = ""] = command.split(" ");
  if (kind === "artisan") return program === "tinker" ? "tinker asks questions, and nobody can answer them here. Use it over SSH." : null;
  return allowed.length && !allowed.includes(program) ? `The server does not run ${program} from here.` : null;
}

/** Commands that throw data away, or take the site down. */
export const isRisky = (command: string): boolean => /\b(migrate:(fresh|reset|refresh|rollback)|db:wipe|key:generate|queue:(flush|clear)|down\b|doctrine:(database:drop|schema:drop)|wp (db (drop|reset|import)|site empty)|rm )/.test(`${command} `);
