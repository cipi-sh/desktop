import type { Audit, EnvComparison, Project, ProjectVersion, Release } from "../api";
import { Findings, type Finding } from "./findings";
import { counted, last } from "./words";

const DAY = 86_400_000;

/** The folder a path is about: a Finder or an editor also gives the one of a
 *  file in it, in quotes, or as `file://`. */
export function folderOf(typed: string): string {
  let path = typed.trim().replace(/^(['"])(.*)\1$/, "$2");
  if (/^file:\/\//i.test(path)) {
    path = path.replace(/^file:\/\//i, "");
    try {
      path = decodeURIComponent(path);
    } catch {
      /* A % of its own: the name is what is written. */
    }
  }
  path = path.replace(/[/\\](\.env(\.[\w-]+)?|composer\.(json|lock)|package(-lock)?\.json|artisan|yarn\.lock|pnpm-lock\.yaml)$/i, "");
  return path.length > 1 ? path.replace(/[/\\]+$/, "") || "/" : path;
}

/** The release a version belongs to: `12.4.1` is of `12`, `8.3.6` of `8.3`. */
export function releaseOf(version: string, releases: readonly Release[]): Release | null {
  const matching = releases.filter((r) => version === r.cycle || version.startsWith(`${r.cycle}.`) || (r.cycle.endsWith(".0") && version.startsWith(`${r.cycle.slice(0, -1)}`)));
  return matching.sort((a, b) => b.cycle.length - a.cycle.length)[0] ?? null;
}

const day = (value: string): string => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const past = (value: string | boolean | undefined, now: number): boolean => value === true || (typeof value === "string" && Date.parse(value) < now);

/** Whether a version is still looked after. */
export function judgeVersion(f: Findings, what: ProjectVersion, releases: readonly Release[] | null, now = Date.now()): void {
  const id = `version-${what.product}`;
  const name = `${what.name} ${what.version}`;
  const release = releases && releaseOf(what.version, releases);
  if (!release) {
    f.info(id, name, { why: "Until when it is supported is not known." });
    return;
  }
  const newest = releases?.find((r) => !past(r.eol, now) && (!r.releaseDate || Date.parse(r.releaseDate) <= now))?.cycle;
  const go = newest && newest !== release.cycle ? `Move to ${what.name} ${newest}.` : undefined;
  if (past(release.eol, now)) f.fail(id, `${name} is no longer supported`, { why: typeof release.eol === "string" ? `Its last security fixes were on ${day(release.eol)}.` : "It gets no more security fixes.", fix: go, weight: 4 });
  else if (typeof release.eol === "string" && Date.parse(release.eol) - now < 120 * DAY) f.warn(id, `${name} is supported until ${day(release.eol)}`, { fix: go, weight: 3 });
  else if (past(release.support, now)) f.pass(id, `${name} gets security fixes only`, { why: typeof release.eol === "string" ? `Until ${day(release.eol)}.` : undefined, weight: 3 });
  else f.pass(id, `${name} is supported`, { why: typeof release.eol === "string" ? `Until ${day(release.eol)}.` : undefined, weight: 3 });
}

export function judgeVersions(versions: readonly ProjectVersion[], known: ReadonlyMap<string, Release[] | null>, now = Date.now()): Finding[] {
  const f = new Findings();
  for (const version of versions) judgeVersion(f, version, known.get(version.product) ?? null, now);
  return f.list;
}

/** The `.env` next to its example. */
export function judgeEnv(env: EnvComparison): Finding[] {
  const f = new Findings();
  if (env.absent) f.fail("env", "There is no .env", { fix: "Copy .env.example to .env, then php artisan key:generate.", weight: 3 });
  else {
    if (env.missing.length) f.fail("env-missing", `${counted(env.missing.length, "name")} of .env.example ${env.missing.length === 1 ? "is" : "are"} not in .env`, { why: "The application falls back to a default, or breaks when it needs it.", examples: env.missing, weight: 3 });
    else f.pass("env-missing", "Every name of .env.example is in .env", { weight: 3 });
    if (env.unlisted.length) f.warn("env-unlisted", `${counted(env.unlisted.length, "name")} of .env ${env.unlisted.length === 1 ? "is" : "are"} not in .env.example`, { why: "Whoever clones the project, or publishes it, does not know they are needed.", fix: "Add them to .env.example, without their values.", examples: env.unlisted });
    if (env.empty.length) f.warn("env-empty", `${counted(env.empty.length, "name")} ${env.empty.length === 1 ? "has" : "have"} a value in the example and none here`, { examples: env.empty });
    if (env.repeated.length) f.warn("env-repeated", "Some names are written twice in .env", { why: "Only one of them counts.", examples: env.repeated, weight: 2 });
  }
  if (env.exposed.length) f.fail("env-exposed", "The example has secrets with a value", { why: "The file goes to the repository, for everybody who can read it.", fix: "Leave the value empty, and change the secret if it was a real one.", examples: env.exposed, weight: 4 });
  return f.list;
}

/** Known vulnerabilities, one finding for each package. */
export function judgeAudit(audit: Audit): Finding[] {
  const f = new Findings();
  const packages = new Map<string, Audit["advisories"]>();
  for (const a of audit.advisories) packages.set(`${a.package.name} ${a.package.version}`, [...(packages.get(`${a.package.name} ${a.package.version}`) ?? []), a]);
  for (const [name, list] of packages) {
    const [worst] = list;
    if (!worst) continue;
    const grave = (worst.severity === "critical" || worst.severity === "high") && !worst.package.dev;
    // The one that fixes them all is the furthest.
    const fixed = last(list.map((a) => a.fixed).filter((v): v is string => !!v).sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
    const update = worst.package.ecosystem === "npm" ? "npm update" : "composer update";
    f.add(grave ? "fail" : "warn", `advisory-${name}`, `${name}: ${counted(list.length, "known vulnerability", "known vulnerabilities")}`, {
      why: [worst.severity !== "unknown" ? `The worst is ${worst.severity}.` : "", worst.summary ? `${worst.summary.replace(/\.$/, "")}.` : "", worst.package.dev ? "The package is only for development." : ""].filter(Boolean).join(" "),
      fix: fixed ? `Update it to ${fixed} or later: ${update} ${worst.package.name}` : "There is no fixed version yet.",
      examples: list.slice(0, 6).map((a) => a.cve ?? a.id),
      weight: grave ? 4 : 2,
    });
  }
  const left = audit.private ? ` ${counted(audit.private, "package")} from a private place ${audit.private === 1 ? "was" : "were"} left out.` : "";
  if (!audit.asked) f.info("advisories", "There is no package to look up", { why: left.trim() || "There is no composer.lock and no package-lock.json." });
  else if (!packages.size) f.pass("advisories", `None of the ${audit.asked} packages has a known vulnerability`, { why: left.trim() || undefined, weight: 4 });
  else if (left) f.info("advisories", left.trim());
  return f.list;
}

export function judgeFiles(project: Project): Finding[] {
  const f = new Findings();
  if (project.lockfiles.length > 1) f.warn("lockfiles", "The project has the lock files of more than one package manager", { why: "They go out of step, and two people get different versions.", fix: "Keep the one you use and delete the others.", examples: project.lockfiles });
  return f.list;
}
