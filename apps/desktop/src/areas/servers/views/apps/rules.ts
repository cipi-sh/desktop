/**
 * What a Cipi server accepts, checked while one types: the same rules its API
 * has, so that nothing is sent only to be refused. Each answers null when the
 * value is fine, or a sentence to show under the field.
 */
import { str } from "../../lib/format";

type Problem = string | null;

export const ENVIRONMENTS = ["production", "staging", "development", "testing"] as const;
export const BUILD_PLACEHOLDER = "npm ci && npm run build";
const RESERVED = ["root", "admin", "www", "mail", "ftp", "mysql", "nginx", "cipi", "api", "gui", "test", "dev", "staging", "production", "demo"];
const DOMAIN = /^(\*\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
const LABEL = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export function nameProblem(value: string, taken: readonly string[] = []): Problem {
  if (!/^[a-z][a-z0-9]{2,31}$/.test(value)) return "3 to 32 lowercase letters or digits, starting with a letter.";
  if (RESERVED.includes(value)) return "Cipi keeps this name for itself. Choose another.";
  return taken.includes(value) ? "An app of this server has this name." : null;
}

export function domainProblem(value: string, taken: Readonly<Record<string, string>> = {}): Problem {
  const domain = value.trim().toLowerCase();
  if (!DOMAIN.test(domain) || domain.length > 255) {
    return /^https?:|\//i.test(domain) ? "Only the domain: no https:// and no path." : "A domain such as app.example.com, or *.example.com.";
  }
  return taken[domain] ? `${taken[domain]} answers on this domain.` : null;
}

export const environmentProblem = (value: string): Problem => (LABEL.test(value.trim()) ? null : "Up to 32 lowercase letters, digits, - or _.");

export function branchProblem(value: string): Problem {
  const branch = value.trim();
  if (branch === "") return null;
  return /^[A-Za-z0-9][A-Za-z0-9._/#+-]{0,63}$/.test(branch) && !branch.includes("..") ? null : "A branch name has letters, digits and . _ - / only.";
}

export function repositoryProblem(value: string, isPublic: boolean): Problem {
  const repository = value.trim();
  if (repository === "") return null;
  if (/\s/.test(repository)) return "An address has no spaces.";
  if (isPublic && !/^https:\/\/\S+\/\S+/.test(repository)) return "A public repository is read by its https:// address.";
  if (!/^(git@[^:]+:\S+|ssh:\/\/\S+|https:\/\/\S+\/\S+)$/.test(repository)) return "An address such as git@github.com:acme/shop.git.";
  return null;
}

export const databaseProblem = (value: string): Problem =>
  /^[a-z][a-z0-9_]{1,63}$/.test(value.trim()) ? null : "2 to 64 lowercase letters, digits or _, starting with a letter.";

/** The build of the assets, run inside every deploy. */
export function buildProblem(value: string): Problem {
  const command = value.trim();
  if (command === "") return null;
  if (command.length > 200) return "200 characters at most.";
  if (/[|<>`]|\$\(/.test(command)) return "Pipes, redirects, backticks and $( ) are not allowed here.";
  if (!/^[a-zA-Z0-9_./= :&;'"-]+$/.test(command)) return "Letters, digits, spaces and . / = : & ; ' \" - _ only.";
  return /^(npm|npx|yarn|pnpm|bun|node)( |$)/.test(command) ? null : "Start it with npm, npx, yarn, pnpm, bun or node.";
}

export const pathProblem = (value: string): Problem => (value.trim() === "" || value.trim().startsWith("/") ? null : "A path starts with /.");

export const docrootProblem = (value: string): Problem => (/^[A-Za-z0-9._/-]{0,64}$/.test(value.trim()) && !value.includes("..") ? null : "A folder of the app, such as public.");

export function goMainProblem(value: string): Problem {
  const main = value.trim();
  if (main === "" || main === ".") return null;
  return /^\.\/[A-Za-z0-9_][A-Za-z0-9_./-]{0,127}$/.test(main) && !main.includes("..") ? null : "A folder of the repository, such as ./cmd/server.";
}

/** Folders kept between releases, one per line or with commas. */
export function directories(value: string): string[] {
  const list = value.split(/[\s,]+/).map((dir) => dir.replace(/^(\.\/)+/, "").replace(/\/+$/, ""));
  return [...new Set(list.filter(Boolean))];
}

export function directoriesProblem(value: string): Problem {
  const list = directories(value);
  const wrong = list.find((dir) => !/^[A-Za-z0-9_][A-Za-z0-9._/-]{0,120}$/.test(dir) || dir.includes("..") || dir.includes("//"));
  if (wrong) return `${wrong} is not a folder inside the repository. Write it like public/uploads.`;
  return list.length > 10 ? "10 folders at most." : null;
}

/** An installed PHP a new app can use, newest first. The API refuses a legacy
 *  one, older than all it can still install. */
export function phpChoices(data: { versions?: unknown; installable?: unknown } | null): { current: string[]; legacy: string[] } {
  const all = (Array.isArray(data?.versions) ? data.versions : [])
    .map((row) => str(row && typeof row === "object" ? (row as { version?: unknown }).version : row))
    .filter(Boolean)
    .sort(newestFirst);
  const installable = (Array.isArray(data?.installable) ? data.installable : []).map(str).filter(Boolean).sort(newestFirst);
  const oldest = installable[installable.length - 1];
  const legacy = oldest ? all.filter((version) => !installable.includes(version) && newestFirst(version, oldest) > 0) : [];
  return { current: all.filter((version) => !legacy.includes(version)), legacy };
}

export const newestFirst = (a: string, b: string): number => b.localeCompare(a, "en", { numeric: true });

/** Puts what the server refused beside the field it is about. The API answers
 *  most refusals with one sentence, not with the name of a field. */
export function fieldOf(message: string, clues: Readonly<Record<string, RegExp>>): string | null {
  return Object.entries(clues).find(([, clue]) => clue.test(message))?.[0] ?? null;
}
