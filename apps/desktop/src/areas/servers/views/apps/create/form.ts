import { APP_TYPES, repositoryName, type App, type AppType } from "../app";
import {
  branchProblem,
  buildProblem,
  databaseProblem,
  directories,
  directoriesProblem,
  docrootProblem,
  domainProblem,
  environmentProblem,
  goMainProblem,
  nameProblem,
  pathProblem,
  repositoryProblem,
} from "../rules";

/** The types a new app can have, the most common first. */
export const KINDS: readonly { value: AppType; label: string; text: string }[] = [
  { value: "laravel", label: APP_TYPES.laravel, text: "With its database, queue worker and scheduler." },
  { value: "wordpress", label: APP_TYPES.wordpress, text: "Classic, Bedrock or Radicle, from a repository." },
  { value: "symfony", label: APP_TYPES.symfony, text: "With Messenger workers if you use them." },
  { value: "node", label: "Node", text: "Next.js, Nuxt, Astro, a single page app or plain files." },
  { value: "laravel-go", label: APP_TYPES["laravel-go"], text: "Built into one binary at every deploy." },
  { value: "laravel-rust", label: APP_TYPES["laravel-rust"], text: "Built into one binary at every deploy." },
  { value: "custom", label: APP_TYPES.custom, text: "Any PHP or HTML site, from Git or over SFTP." },
];

export type NodeMode = "ssr" | "spa" | "static";
export const NODE_MODES: readonly { value: NodeMode; label: string }[] = [
  { value: "ssr", label: "Server (SSR)" },
  { value: "spa", label: "Single page" },
  { value: "static", label: "Static files" },
];

/** What Cipi fills in for each framework, so that the form can show it. */
export const PRESETS: Record<string, { label: string; mode: NodeMode; start: string; output: string }> = {
  next: { label: "Next.js", mode: "ssr", start: "npx next start -H 127.0.0.1", output: "" },
  nuxt: { label: "Nuxt", mode: "ssr", start: "node .output/server/index.mjs", output: "" },
  sveltekit: { label: "SvelteKit", mode: "ssr", start: "node build", output: "" },
  astro: { label: "Astro", mode: "ssr", start: "node ./dist/server/entry.mjs", output: "" },
  remix: { label: "Remix", mode: "ssr", start: "npm run start", output: "" },
  vite: { label: "Vite", mode: "spa", start: "", output: "dist" },
};

/** WordPress: where the repository keeps what is served. */
export const LAYOUTS = {
  classic: { label: "Classic", docroot: "", text: "WordPress at the root of the repository." },
  bedrock: { label: "Bedrock", docroot: "web", text: "Served from web/, configured by a .env." },
  radicle: { label: "Radicle", docroot: "public", text: "Served from public/, configured by a .env." },
} as const;
export type Layout = keyof typeof LAYOUTS;

export interface AppForm {
  kind: AppType;
  repository: string;
  /** Somebody else's repository, read over https: no key and no webhook on it. */
  isPublic: boolean;
  branch: string;
  user: string;
  domain: string;
  env: string;
  php: string;
  engine: string;
  octane: boolean;
  /** The front-end build of a PHP app; empty for the default of its type. */
  assets: string;
  docroot: string;
  layout: Layout;
  /** Symfony: Messenger workers, off unless asked for. */
  worker: boolean;
  messengerScheduler: boolean;
  /** Rust and Go: on unless turned off. */
  queue: boolean;
  scheduler: boolean;
  ssr: boolean;
  goMain: string;
  preset: string;
  mode: NodeMode;
  nodeVersion: string;
  build: string;
  start: string;
  output: string;
  health: string;
  db: string;
  noDb: boolean;
  sharedDirs: string;
  recreate: boolean;
}

export const emptyForm = (): AppForm => ({
  kind: "laravel",
  repository: "",
  isPublic: false,
  branch: "",
  user: "",
  domain: "",
  env: "production",
  php: "",
  engine: "",
  octane: false,
  assets: "",
  docroot: "",
  layout: "classic",
  worker: false,
  messengerScheduler: false,
  queue: true,
  scheduler: true,
  ssr: false,
  goMain: "",
  preset: "",
  mode: "ssr",
  nodeVersion: "",
  build: "",
  start: "",
  output: "",
  health: "",
  db: "",
  noDb: false,
  sharedDirs: "",
  recreate: false,
});

/** What the form asks for, by type: the rest is neither shown nor sent. */
export interface Asks {
  php: boolean;
  node: boolean;
  compiled: boolean;
  repositoryRequired: boolean;
  /** Made with its database unless told not to, or only when it is named. */
  database: "own" | "optional" | "named";
  engine: boolean;
  docroot: boolean;
  assets: boolean;
  sharedDirs: boolean;
  /** A process of its own that a deploy switches to. */
  ownServer: boolean;
}

export function asks(form: AppForm): Asks {
  const { kind } = form;
  const node = kind === "node";
  const compiled = kind === "laravel-rust" || kind === "laravel-go";
  const database = kind === "laravel" ? "own" : node || kind === "custom" ? "named" : "optional";
  return {
    php: !node && !compiled,
    node,
    compiled,
    repositoryRequired: kind !== "custom",
    database,
    engine: kind !== "wordpress" && (database === "own" || (database === "named" ? form.db.trim() !== "" : !form.noDb)),
    docroot: kind === "custom" || kind === "symfony",
    assets: ["laravel", "symfony", "wordpress"].includes(kind),
    sharedDirs: kind !== "custom",
    ownServer: compiled || (node && form.mode === "ssr"),
  };
}

export type Problems = Partial<Record<keyof AppForm, string>>;

/** What still stops the form, by field. `apps` are those the server has. */
export function problems(form: AppForm, apps: readonly App[]): Problems {
  const need = asks(form);
  const owners: Record<string, string> = {};
  for (const app of apps) for (const domain of [app.domain, ...(app.aliases ?? [])]) if (domain) owners[domain.toLowerCase()] = app.app;
  const repository = form.repository.trim();
  const wanted = need.database !== "own" && !(need.database === "optional" && form.noDb) && form.db.trim() !== "";
  const found: Partial<Record<keyof AppForm, string | null>> = {
    user: nameProblem(form.user.trim(), apps.map((app) => app.app)),
    domain: domainProblem(form.domain, owners),
    env: environmentProblem(form.env),
    repository: repository === "" && need.repositoryRequired ? "Every deploy is a release of a repository. A site without one is a Custom PHP app." : repositoryProblem(repository, form.isPublic),
    branch: repository ? branchProblem(form.branch) : null,
    php: need.php && !form.php ? "Choose a PHP version." : null,
    db: wanted ? databaseProblem(form.db) : null,
    docroot: need.docroot ? docrootProblem(form.docroot) : null,
    assets: need.assets ? buildProblem(form.assets) : null,
    build: need.node || need.compiled ? buildProblem(form.build) : null,
    health: need.ownServer ? pathProblem(form.health) : null,
    goMain: form.kind === "laravel-go" ? goMainProblem(form.goMain) : null,
    sharedDirs: need.sharedDirs ? directoriesProblem(form.sharedDirs) : null,
  };
  return Object.fromEntries(Object.entries(found).filter(([, problem]) => problem)) as Problems;
}

/** The body of `POST /apps`: only what the type takes, and only what differs
 *  from what the server does by itself, so that older servers accept it. */
export function payload(form: AppForm, engines: readonly string[]): Record<string, unknown> {
  const need = asks(form);
  const body: Record<string, unknown> = { user: form.user.trim(), domain: form.domain.trim().toLowerCase(), env: form.env.trim() };
  const put = (key: string, value: string): void => {
    if (value.trim() !== "") body[key] = value.trim();
  };

  put("repository", form.repository);
  if (body.repository) {
    put("branch", form.branch);
    if (form.isPublic) body.public = true;
  }

  if (need.php) body.php = form.php;
  if (need.assets) put("node_build", form.assets);
  if (form.kind === "laravel" || form.kind === "custom") body.custom = form.kind === "custom";
  else if (form.kind !== "node") body.framework = form.kind;

  if (form.kind === "laravel" && form.octane) body.octane = true;
  // Always said: an older Cipi asks for it when it is missing, and nobody is there to answer.
  if (form.kind === "custom") body.docroot = form.docroot.trim() || "/";
  if (form.kind === "symfony") {
    put("docroot", form.docroot);
    if (form.worker) body.worker = true;
    if (form.messengerScheduler) body.scheduler = true;
  }
  if (form.kind === "wordpress") put("docroot", LAYOUTS[form.layout].docroot);

  if (need.node || need.compiled) {
    put("node_version", form.nodeVersion);
    put("build", form.build);
  }
  if (need.node) {
    body.node = form.mode;
    put("framework", form.preset);
    put(form.mode === "ssr" ? "start" : "output", form.mode === "ssr" ? form.start : form.output);
  }
  if (need.ownServer) put("health_path", form.health);
  if (need.compiled) {
    if (!form.queue) body.queue = false;
    if (!form.scheduler) body.scheduler = false;
    if (form.ssr) body.ssr = true;
    if (form.kind === "laravel-go" && form.goMain.trim() !== ".") put("go_main", form.goMain);
  }

  if (need.database === "optional" && form.noDb) body.no_db = true;
  else if (need.database !== "own") put("db", form.db);
  if (need.engine && engines.includes(form.engine)) body.engine = form.engine;

  const dirs = need.sharedDirs ? directories(form.sharedDirs) : [];
  if (dirs.length) body.shared_dirs = dirs;
  if (need.ownServer && form.recreate) body.switch = "recreate";
  return body;
}

/** A name for the app, from its repository: `acme/my-shop` is `myshop`. */
export function suggestUser(repository: string): string {
  const name = repositoryName(repository.trim()).split("/").pop() ?? "";
  const clean = name.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^[0-9]+/, "").slice(0, 32);
  return nameProblem(clean) === null ? clean : "";
}

/** The engine to start on: Rust and Go are at their best on PostgreSQL. */
export function preferredEngine(kind: AppType, engines: readonly { engine: string; default?: boolean }[]): string {
  if ((kind === "laravel-rust" || kind === "laravel-go") && engines.some((e) => e.engine === "pgsql")) return "pgsql";
  return (engines.find((e) => e.default) ?? engines[0])?.engine ?? "";
}

/** Which field a refusal of the server is about. */
export const CLUES: Readonly<Record<string, RegExp>> = {
  domain: /\bdomain\b/i,
  repository: /\brepository\b/i,
  branch: /\bbranch\b/i,
  db: /\bdatabase\b.*\b(exists|name)\b/i,
  php: /\bphp\b.*\b(version|install)/i,
  user: /\b(user|username|app)\b.*\b(exists|reserved|taken|invalid)\b/i,
};
