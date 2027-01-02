import { Compass, MessageCircleQuestion, PencilLine, Sparkles } from "lucide-vue-next";

import type { SiteEntry } from "@/ipc/types";

import type { Agent, Mode } from "./api";
import type { Place } from "./useChats";

export const AGENTS: Record<Agent, { name: string; maker: string; plan: string; keyAt: string; key: string }> = {
  claude: { name: "Claude Code", maker: "Anthropic", plan: "Claude subscription", key: "Anthropic API key", keyAt: "https://platform.claude.com/settings/keys" },
  codex: { name: "Codex", maker: "OpenAI", plan: "ChatGPT plan", key: "OpenAI API key", keyAt: "https://platform.openai.com/api-keys" },
  cursor: { name: "Cursor", maker: "Anysphere", plan: "Cursor subscription", key: "Cursor API key", keyAt: "https://cursor.com/dashboard" },
};
export const AGENT_IDS: Agent[] = ["claude", "codex", "cursor"];

/** What a mode means depends on whether the assistant can stop and ask. */
export function modesOf(agent: Agent, local = false): { id: Mode; name: string; hint: string; icon: typeof Compass }[] {
  const asks = agent === "claude";
  const all: ReturnType<typeof modesOf> = [
    { id: "plan", name: "Plan", icon: Compass, hint: "Reads and proposes. Changes nothing." },
    { id: "ask", name: asks ? "Ask first" : "Answer only", icon: MessageCircleQuestion, hint: asks ? "Asks before each change and each command." : "Reads and answers. It cannot stop to ask, so it changes nothing." },
    { id: "edit", name: "Edit", icon: PencilLine, hint: asks ? "Changes files on its own, asks before commands." : agent === "codex" ? "Changes files and runs commands, in the folder of the site only." : "Changes files and runs commands on its own." },
    { id: "auto", name: "Autopilot", icon: Sparkles, hint: asks ? "Goes to the end. Claude Code checks each action by itself." : agent === "codex" ? "As Edit, and may also use the network." : "Goes to the end without its sandbox." },
  ];
  // What looks at each action there is a model of Anthropic.
  return local && agent === "claude" ? all.filter((m) => m.id !== "auto") : all;
}

export function modelsOf(agent: Agent): { value: string; label: string }[] {
  const usual = { value: "", label: "Default model" };
  if (agent !== "claude") return [usual];
  return [usual, { value: "fable", label: "Fable" }, { value: "opus", label: "Opus" }, { value: "sonnet", label: "Sonnet" }, { value: "haiku", label: "Haiku" }];
}
export function effortsOf(agent: Agent): { value: string; label: string }[] {
  if (agent === "cursor") return [];
  const all = [{ value: "", label: "Default effort" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "xhigh", label: "Extra high" }];
  return agent === "claude" ? [...all, { value: "max", label: "Max" }] : all;
}

export const FRAMEWORKS: Record<string, string> = {
  laravel: "a Laravel app", wordpress: "a WordPress site", symfony: "a Symfony app", laravel_rust: "a Laravel Rust app", laravel_go: "a Laravel Go app",
};

/** What the assistant cannot find out from the files. */
export function contextOf(site: SiteEntry, url: string): string {
  return [
    `You are in the folder of "${site.name}", ${FRAMEWORKS[site.framework ?? ""] ?? "a site"} on the user's own computer.`,
    `Cipi for desktop serves it at ${url} with PHP ${site.php}, so do not start a web server.`,
    "`php`, `composer`, `wp` and `node` on the PATH are the versions this site uses.",
    "Databases and Redis run as services of Cipi on 127.0.0.1, and mail sent to the port of its mail catcher (2525 unless changed) is caught, never delivered.",
    "Name files by their path from this folder, with the line where it helps: `app/Models/User.php:42`.",
    "If there is a `.brief` folder, it says what this project should become: read `.brief/README.md` before you plan or build something new.",
    "If there is a `.docs` folder, it says how this project works: start from `.docs/README.md`, and change a page in the same go as the code it describes, as `.docs/AGENTS.md` says.",
  ].join(" ");
}
/** A brief whose project does not exist yet. */
const NO_PROJECT = [
  "You are in the folder of a brief, in Cipi for desktop on the user's own computer. Its project does not exist yet, so there is no code to look at.",
  "Everything is in `.brief`: read `.brief/README.md` first. Write only in that folder.",
].join(" ");

const ANYWHERE = [
  "git status:*", "git diff:*", "git log:*", "git show:*", "composer install:*", "composer show:*", "composer validate:*",
  "npm ci:*", "npm run build:*", "npm run lint:*", "npm test:*", "php -l:*", "php -v",
];
const BY_FRAMEWORK: Record<string, string[]> = {
  laravel: ["php artisan test:*", "php artisan route:list:*", "php artisan about:*", "php artisan list:*", "php artisan migrate:status:*", "vendor/bin/pint:*", "vendor/bin/pest:*", "vendor/bin/phpunit:*", "vendor/bin/phpstan:*"],
  symfony: ["bin/console debug:*", "bin/console lint:*", "php bin/console debug:*", "php bin/console lint:*", "vendor/bin/phpunit:*", "vendor/bin/phpstan:*"],
  wordpress: ["wp plugin list:*", "wp theme list:*", "wp core version:*", "wp option get:*", "wp post list:*"],
};
/** Everyday commands that stay in the folder: Claude Code runs them without
 *  asking, in every mode but Plan. */
export const everyday = (framework: string | null | undefined): string[] =>
  [...[...ANYWHERE, ...(BY_FRAMEWORK[framework ?? ""] ?? [])].map((command) => `Bash(${command})`), "Edit(.brief/**)", "Edit(.docs/**)"];

export const placeOf = (site: SiteEntry, url: string): Place => ({
  root: site.document_root, everyday: everyday(site.framework), context: site.name.startsWith("brief:") ? NO_PROJECT : contextOf(site, url),
});

/** Whether an account uses a model of this computer: those have a name of
 *  their own. */
export const isLocal = (account: string): boolean => account.endsWith("-local");
