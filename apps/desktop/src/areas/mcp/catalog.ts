import type { Draft, Field } from "./api";

/** A server worth knowing, ready to be added. */
export interface Known {
  id: string;
  name: string;
  /** What an assistant can do with it. */
  does: string;
  group: "Laravel and PHP" | "Errors and tasks" | "Code and hosting" | "Documentation" | "Browser" | "Data";
  /** What happens after it is chosen. */
  asks: "sign-in" | "token" | "nothing";
  /** Where its token is made. */
  at?: string;
  /** Only makes sense in a project. */
  project?: boolean;
  draft: Draft;
}

const address = (name: string, url: string, headers: Field[] = []): Draft => ({ name, kind: "address", url, headers });
const command = (name: string, line: string, env: Field[] = []): Draft => {
  const [first = "", ...args] = line.split(" ");
  return { name, kind: "command", command: first, args, env };
};

/** Every address here is the one its maker publishes. */
export const KNOWN: readonly Known[] = [
  { id: "boost", name: "Laravel Boost", does: "Knows the routes, models, database and logs of the app, and the docs of the exact versions it uses", group: "Laravel and PHP", asks: "nothing", project: true, draft: command("laravel-boost", "php artisan boost:mcp") },
  { id: "nightwatch", name: "Laravel Nightwatch", does: "Reads the exceptions, slow requests and failed jobs of production", group: "Laravel and PHP", asks: "sign-in", draft: address("nightwatch", "https://nightwatch.laravel.com/mcp") },
  { id: "sentry", name: "Sentry", does: "Finds issues, reads their stack traces and follows a release", group: "Errors and tasks", asks: "sign-in", draft: address("sentry", "https://mcp.sentry.dev/mcp") },
  { id: "linear", name: "Linear", does: "Reads and writes issues, projects and comments", group: "Errors and tasks", asks: "sign-in", draft: address("linear", "https://mcp.linear.app/mcp") },
  { id: "atlassian", name: "Jira and Confluence", does: "Reads and writes issues and pages of Atlassian Cloud", group: "Errors and tasks", asks: "sign-in", draft: address("atlassian", "https://mcp.atlassian.com/v1/mcp") },
  { id: "notion", name: "Notion", does: "Searches, reads and writes pages and databases", group: "Errors and tasks", asks: "sign-in", draft: address("notion", "https://mcp.notion.com/mcp") },
  {
    id: "github", name: "GitHub", does: "Works with issues, pull requests, actions and code search", group: "Code and hosting", asks: "token", at: "https://github.com/settings/personal-access-tokens/new",
    draft: address("github", "https://api.githubcopilot.com/mcp/", [{ name: "Authorization", value: "", secret: true, label: "Personal access token", hint: "A fine-grained one, with only the repositories it needs" }]),
  },
  { id: "gitlab", name: "GitLab", does: "Works with issues, merge requests and pipelines of gitlab.com", group: "Code and hosting", asks: "sign-in", draft: address("gitlab", "https://gitlab.com/api/v4/mcp") },
  { id: "cloudflare", name: "Cloudflare", does: "Manages DNS, Workers, R2 and the rest of an account", group: "Code and hosting", asks: "sign-in", draft: address("cloudflare", "https://mcp.cloudflare.com/mcp") },
  { id: "vercel", name: "Vercel", does: "Reads projects, deployments and their logs", group: "Code and hosting", asks: "sign-in", draft: address("vercel", "https://mcp.vercel.com") },
  { id: "context7", name: "Context7", does: "Brings the current documentation of thousands of libraries", group: "Documentation", asks: "nothing", draft: address("context7", "https://mcp.context7.com/mcp") },
  { id: "deepwiki", name: "DeepWiki", does: "Answers questions on any public repository of GitHub", group: "Documentation", asks: "nothing", draft: address("deepwiki", "https://mcp.deepwiki.com/mcp") },
  { id: "playwright", name: "Playwright", does: "Opens the site in a browser, clicks through it and checks what it sees", group: "Browser", asks: "nothing", draft: command("playwright", "npx -y @playwright/mcp@latest") },
  { id: "devtools", name: "Chrome DevTools", does: "Reads the console, the network and the performance of a page in Chrome", group: "Browser", asks: "nothing", draft: command("chrome-devtools", "npx -y chrome-devtools-mcp@latest") },
  { id: "supabase", name: "Supabase", does: "Reads and changes the tables, functions and logs of a project", group: "Data", asks: "sign-in", draft: address("supabase", "https://mcp.supabase.com/mcp") },
  { id: "neon", name: "Neon", does: "Works with Postgres databases and their branches", group: "Data", asks: "sign-in", draft: address("neon", "https://mcp.neon.tech/mcp") },
  { id: "stripe", name: "Stripe", does: "Reads customers, payments and the docs of Stripe", group: "Data", asks: "sign-in", draft: address("stripe", "https://mcp.stripe.com") },
];

const words = (text: string): string => text.toLowerCase();

/** The ones to show: for a project the ones that fit it come first. */
export function suggested(query: string, place: { site: boolean; framework?: string }, taken: readonly string[]): Known[] {
  const laravel = place.framework === "laravel";
  const wanted = words(query.trim());
  return KNOWN.filter((k) => !k.project || (place.site && laravel))
    .filter((k) => !taken.includes(k.draft.name))
    .filter((k) => !wanted || words(`${k.name} ${k.does} ${k.group} ${k.draft.name}`).includes(wanted))
    .sort((a, b) => Number(laravel && b.group === "Laravel and PHP") - Number(laravel && a.group === "Laravel and PHP"));
}
