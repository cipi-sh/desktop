/**
 * What a job of a Cipi server says when it ends, read from its output and its
 * result: the error in one line, what to check, and the things it leaves (a
 * password shown once, the path of a dump). Ported from cipi/gui's
 * `JobOutputParser`, so both say the same of the same job.
 */

/** A job as `GET /jobs/{id}` gives it. */
export interface JobReply {
  id?: string;
  type?: string;
  status?: string;
  output?: string | null;
  exit_code?: number | null;
  result?: Record<string, unknown> | null;
}

export interface JobSecret {
  label: string;
  value: string;
  masked: boolean;
}

export interface RepositoryAccess {
  status: "ok" | "nobranch" | "denied";
  branch: string | null;
  error: string | null;
  hint: string | null;
}

export type YmlOutcome = "applied" | "unchanged" | "partial" | "blocked" | "invalid" | "no-file";

export interface YmlResult {
  outcome: YmlOutcome;
  applied: number;
  failed: number;
  failures: string[];
  blockers: string[];
  errors: string[];
}

export interface EngineGone {
  action: "removed" | "switched";
  label: string;
  to: string | null;
  databases: string[];
  dumps: string | null;
  dataKept: string | null;
  appsLocal: string[];
  defaultEngine: string | null;
}

export interface JobOutcome {
  output: string;
  error: string | null;
  /** The command failed, but the release it published is live. */
  published: boolean;
  hints: string[];
  secrets: JobSecret[];
  backupFile: string | null;
  repository: RepositoryAccess | null;
  build: string | null;
  yml: YmlResult | null;
  engineGone: EngineGone | null;
}

const YML_OUTCOMES: readonly string[] = ["applied", "unchanged", "partial", "blocked", "invalid", "no-file"];
/** Deployer ends a failure with its own usage, which is not the error. */
const DEPLOYER_USAGE = /\n\s*deploy \[-p\|--parallel\][\s\S]*$/;
/** The steps Cipi gives 30 minutes, not Deployer's 5. */
const BUILD_STEPS = ["cipi:node_build", "node:install", "node:build"];
const UPDATE = "Run sudo cipi self-update on the server";

const text = (value: unknown): string | null =>
  (typeof value === "string" || typeof value === "number") && String(value).trim() !== "" ? String(value).trim() : null;
const names = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(text).filter((v): v is string => v !== null) : [];
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

// eslint-disable-next-line no-control-regex
export const stripAnsi = (value: string): string => value.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "");

export function cleanOutput(output: string): string {
  return stripAnsi(output).replace(/\r\n/g, "\n").replace(DEPLOYER_USAGE, "").trimEnd();
}

const isUsage = (line: string): boolean => /^deploy \[-p\|--parallel\]/.test(line.trim());
const isNoise = (line: string): boolean => {
  const trimmed = line.trim();
  return ["✔ Ok", "➤ Executing task deploy:failed", "==============="].includes(trimmed) || trimmed.startsWith("➤ Executing task ");
};

interface DeployTimeout {
  step: string | null;
  seconds: number;
  build: boolean;
}

/** A deploy Deployer stopped on its clock, and the step it was in. */
export function deployTimeout(output: string): DeployTimeout | null {
  const clean = stripAnsi(output);
  const hit = /exceeded the timeout of (\d+) seconds/.exec(clean);
  if (!hit) return null;
  const steps = [...clean.slice(0, hit.index).matchAll(/^\s*(?:\[[^\]\n]*\]\s*)?(?:➤ Executing )?task ([A-Za-z0-9:_-]+)\s*$/gmu)];
  const step = steps[steps.length - 1]?.[1] ?? null;
  return { step, seconds: Number(hit[1]), build: step !== null && BUILD_STEPS.includes(step) };
}

function timeoutError({ step, seconds, build }: DeployTimeout): string {
  const ran = seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} minutes` : `${seconds} seconds`;
  const what = build ? `The build (${step})` : step ? `The step ${step}` : "A step of the deploy";
  return `${what} ran for ${ran}, the most it is given, and was stopped.`;
}

/** A Laravel Rust build with no driver for the database of its app. */
function missingDriver(clean: string): string | null {
  const flat = clean.replace(/\s+/g, " ");
  const hit = /The database of this app is ([A-Za-z]+) \(DATABASE_URL[^)]*\) and the binary of this repository would have no driver for it/.exec(flat);
  if (!hit) return null;
  const feature = new RegExp(`${hit[1]} needs (database-[a-z]+)\\.`).exec(flat)?.[1];
  return `This build has no driver for the app's database: ${hit[1]} needs ${feature ? `the ${feature} feature of laravel-rust.` : "its own feature of laravel-rust."}`;
}

export function ymlResult(result: Record<string, unknown>): YmlResult | null {
  if (typeof result.outcome !== "string" || !YML_OUTCOMES.includes(result.outcome)) return null;
  return {
    outcome: result.outcome as YmlOutcome,
    applied: Number(result.applied) || 0,
    failed: Number(result.failed) || 0,
    failures: names(result.failures),
    blockers: names(result.blockers),
    errors: names(result.errors),
  };
}

function ymlError(result: Record<string, unknown>): string | null {
  const yml = ymlResult(result);
  switch (yml?.outcome) {
    case "partial":
      return `cipi.yml applied in part: ${count(yml.failed, "change")} failed, ${yml.applied} applied.`;
    case "blocked":
      return `cipi.yml not applied: ${count(yml.blockers.length, "blocker")} to resolve first.`;
    case "invalid":
      return "cipi.yml is not valid, so nothing was applied.";
    case "no-file":
      return "There is no cipi.yml in the current release.";
    default:
      return null;
  }
}

/** The most telling line of a failed job. */
export function errorOf(output: string, result: Record<string, unknown> = {}): string {
  const said = text(result.error);
  if (said && !isUsage(said)) return said;
  const yml = ymlError(result);
  if (yml) return yml;

  const clean = cleanOutput(output);
  const timeout = deployTimeout(clean);
  if (timeout) return timeoutError(timeout);
  const stopped = /\[cipi-api\]\s*(Stopped after \d+ minutes[^\n]*)/.exec(clean);
  if (stopped?.[1]) return stopped[1].trim();
  const driver = missingDriver(clean);
  if (driver) return driver;

  const errors = [...clean.matchAll(/\[ERROR\]\s*(.+?)(?:\n|$)/g)].map((m) => (m[1] ?? "").trim());
  if (errors.length > 1 && /^Stopped unexpectedly at deploy\.sh:\d+ in _deploy_run\(\)/.test(errors[0] ?? "")) errors.shift();
  if (errors[0]) return errors[0];

  const patterns = [
    /(Deploy failed \(exit \d+\))/,
    /In Client\.php line \d+:\s*\n\s*\n\s*([\s\S]+?)(?:\n\s*\n|$)/,
    /The command ".+?" failed\.\s*\n\s*\n\s*Exit Code:[\s\S]*?\n\s*\n\s*Host Name:[\s\S]*?\n\s*\n\s*=+\s*\n\s*([\s\S]+?)(?:\n\s*\n|$)/,
    /(ssh: connect to host .+)$/m,
    /(fatal: .+)$/m,
    /(Could not read from remote repository\.)/,
    /(Permission denied \(publickey\)\.?)/,
    /(Composer[^\n]+failed[^\n]*)/i,
  ];
  for (const pattern of patterns) {
    const hit = pattern.exec(clean)?.[1];
    if (hit) return hit.trim();
  }
  const rest = clean.split("\n").filter((line) => line.trim() !== "" && !isUsage(line) && !isNoise(line));
  return rest[rest.length - 1]?.trim() ?? "The job failed without saying why.";
}

/** Whether a deploy's output says the release went live, whatever came after. */
export function isPublished(output: string): boolean {
  const clean = stripAnsi(output);
  return clean.includes("Successfully deployed!") || /^\s*✓ Deploy completed/mu.test(clean);
}

function publishedError(output: string, exitCode: number | null): string {
  const clean = cleanOutput(output);
  const marks = [clean.indexOf("Successfully deployed!"), clean.indexOf("✓ Deploy completed")].filter((at) => at >= 0);
  const after = marks.length ? clean.slice(Math.min(...marks)) : clean;
  const how = exitCode === null ? "ended with an error" : `exited with code ${exitCode}`;
  const why = /\[(?:ERROR|WARN)\]\s*(.+?)(?:\n|$)/.exec(after)?.[1]?.trim();
  return why
    ? `The release is live, but cipi deploy ${how} afterwards: ${why}`
    : `The release is live, but cipi deploy ${how} afterwards without saying why. Look at the deploy log.`;
}

function isDeploy(output: string, type: string | null): boolean {
  if (type && ["app-deploy", "app-deploy-rollback", "app-deploy-unlock"].includes(type)) return true;
  const clean = stripAnsi(output);
  return clean.includes("dep deploy") || clean.includes("Deploy failed");
}

/** What to check after a deploy that failed, from what it printed. */
export function deployHints(output: string): string[] {
  const live = "Nothing was published: the previous release is still live.";
  const clean = stripAnsi(output);
  const timeout = deployTimeout(output);
  if (timeout?.build && timeout.seconds <= 300) {
    return [
      `The frontend build is the long step of a deploy: an up-to-date Cipi gives it 30 minutes, not 5. ${UPDATE}, then deploy again.`,
      "On a server that is up to date, the deploy.php of this app was edited by hand and kept the old limit: the output names the command that writes it again.",
      live,
    ];
  }
  if (timeout) {
    return [
      timeout.build
        ? "A build that needs this long is usually short of memory, or waiting for an answer nobody gives: the deploy log shows where it stopped."
        : "Every step of a deploy has 5 minutes, the frontend build 30: the deploy log shows what this one was doing.",
      "Run it on the server to watch it: sudo cipi deploy <app>",
      live,
    ];
  }
  const branch = /fatal: not a valid object name: (\S+)|fatal: couldn't find remote ref (?:refs\/heads\/)?(\S+)|fatal: Remote branch (\S+) not found/.exec(clean);
  if (branch) {
    return [
      `The repository has no branch "${branch[1] ?? branch[2] ?? branch[3]}". Choose one it has in the app's settings, then deploy again.`,
      "An up-to-date Cipi names the branches the repository has, in the output below.",
      "Nothing was published.",
    ];
  }
  if (clean.includes("Permission denied (publickey)")) {
    return [
      "The Git host refused this app's deploy key: add it to the repository as a read-only deploy key.",
      "A public repository needs no key when it is given by its https:// address: change it in the app's settings.",
      "Nothing was published.",
    ];
  }
  if (missingDriver(clean) || clean.includes("uses an unsupported or disabled driver")) {
    return [
      `A Laravel Rust app has the driver of its database compiled in, and this build has none for the database the app was given. An up-to-date Cipi adds it by itself. ${UPDATE}, then deploy again.`,
      "Where it cannot be added, the output says why and what to change: the feature in Cargo.toml, a PostgreSQL database, or no DATABASE_URL.",
      "Nothing was published.",
    ];
  }
  if (clean.includes("[cipi-api] Stopped after")) {
    return [
      "The API closes a job that runs longer than it lets one run. Whether the deploy still runs on the server: sudo cipi deploy <app> --status",
      "If it left a lock behind, unlock the deploy and try again.",
    ];
  }
  return [
    "Check that the app has a Git repository, and that its deploy key is added there.",
    "A Git host of your own has to be trusted first: sudo cipi deploy <app> --trust-host=git.example.com",
    "If a deploy is stuck, unlock it and try again.",
  ];
}

/** The credentials a job gives once, in the order to show them. */
export function secretsOf(result: Record<string, unknown>): JobSecret[] {
  if (engineGone(result)) return [];
  const rows: JobSecret[] = [];
  const add = (label: string, value: unknown, masked = false): void => {
    if ((typeof value === "string" || typeof value === "number") && String(value) !== "") rows.push({ label, value: String(value), masked });
  };
  const ssh = record(result.ssh);
  add("SSH / SFTP user", ssh.user);
  add("SSH password", ssh.password, true);
  const database = record(result.database);
  add("Database user", database.user);
  add("Database password", database.password, true);
  if (!result.ssh) {
    add("Database", typeof result.database === "string" ? result.database : null);
    add("Engine", result.engine);
    add("User", result.user);
    add("Password", result.password, true);
    add("Connection URL", result.url, true);
  }
  add("Deploy key", result.deploy_key);
  add("Webhook URL", result.webhook ?? result.webhook_url);
  add("Webhook token", result.webhook_token, true);
  return rows;
}

function repositoryOf(result: Record<string, unknown>): RepositoryAccess | null {
  const access = record(result.repository_access);
  if (access.status !== "ok" && access.status !== "nobranch" && access.status !== "denied") return null;
  return { status: access.status, branch: text(access.branch), error: text(access.error), hint: text(access.hint) };
}

const ENGINES: Record<string, string> = { mysql: "MySQL", mariadb: "MariaDB", pgsql: "PostgreSQL" };
const engine = (value: string | null): string | null => (value === null ? null : (ENGINES[value] ?? value));

/** What a finished `cipi db uninstall` did, and where it left the data. */
function engineGone(result: Record<string, unknown>): EngineGone | null {
  const { action } = result;
  if ((action !== "removed" && action !== "switched") || typeof result.engine !== "string") return null;
  const was = action === "switched" ? text(result.from) : text(result.server);
  return {
    action,
    label: engine(was ?? result.engine) ?? "",
    to: action === "switched" ? engine(text(result.server)) : null,
    databases: names(result.databases),
    dumps: text(result.dumps),
    dataKept: text(result.data_kept),
    appsLocal: names(result.apps_local),
    defaultEngine: engine(text(result.default)),
  };
}

/** The output without the passwords it printed: they are in the rows above it,
 *  and a log is what one pastes in a ticket. Longest first, so that a URL goes
 *  whole before the password inside it. */
export function hideSecrets(output: string, secrets: readonly JobSecret[]): string {
  return secrets
    .filter((s) => s.masked && s.value.length >= 6)
    .map((s) => s.value)
    .sort((a, b) => b.length - a.length)
    .reduce((all, value) => all.split(value).join("••••••••"), output);
}

export function outcomeOf(reply: JobReply, type: string | null = null): JobOutcome {
  const result = record(reply.result);
  const raw = reply.output ?? "";
  const failed = reply.status === "failed";
  const kind = reply.type ?? type;
  const deploy = failed && isDeploy(raw, kind);
  const published = deploy && isPublished(raw);
  const secrets = secretsOf(result);
  const hints = published
    ? ["The release is live: nothing was rolled back.", "Check the post-deploy steps of cipi.yml and the deploy log."]
    : deploy
      ? deployHints(raw)
      : [];
  return {
    output: hideSecrets(cleanOutput(raw), secrets),
    error: !failed ? null : published ? publishedError(raw, reply.exit_code ?? null) : errorOf(raw, result),
    published,
    hints,
    secrets,
    backupFile: text(result.file),
    repository: repositoryOf(result),
    build: text(result.build),
    yml: ymlResult(result),
    engineGone: engineGone(result),
  };
}
