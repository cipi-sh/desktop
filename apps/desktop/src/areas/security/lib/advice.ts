/** Why each finding matters and what to do about it, in words, and the command
 *  that does it when there is one. The rules are named in `crates/cipi-guard`. */
import type { Finding } from "../backend";

export interface Advice {
  why: string;
  fix: string;
}
type Say = (f: Finding) => string;
interface Rule {
  why: string | Say;
  fix: string | Say;
}

const fixedIn = (f: Finding): string => (f.package?.fixed ? `Update it to ${f.package.fixed} or later.` : "");
const PARAMETERS = "Pass the value apart from the SQL, with a placeholder: where('name', $name), or DB::select('… where name = ?', [$name]). In WordPress, $wpdb->prepare().";

const RULES: Record<string, Rule> = {
  // ── packages ──
  package: {
    why: (f) => (f.package?.dev ? "It is only there to work on the project and does not go online, but it runs on this computer." : "A known vulnerability is looked for on every site by programs that never sleep."),
    fix: (f) => fixedIn(f) || "No version is without it yet. Read the advisory: it often says how to live with it until then, and whether your site is touched at all.",
  },
  audit: { why: "A known vulnerability is looked for on every site by programs that never sleep.", fix: "Update the package. If nothing newer is allowed by composer.json, widen its version there." },
  eol: { why: "What is found from now on stays open: nobody is going to fix it.", fix: "Plan the move to a version that is supported. Do it here first, and look at the site." },
  php: { why: "These are fixed in the PHP that came after. What matters for your site is the PHP of its server.", fix: "Update PHP in Local, PHP, and on the server." },
  fresh: { why: "Packages that were broken into are usually noticed within a few days. These are younger than that.", fix: "If you updated on purpose, leave it. Otherwise wait a few days before putting it online." },
  autoload: { why: "A package can name files that run at every request. Most do it for good reasons; a package that was broken into does it too.", fix: "Nothing to do for the names you know. Look at the others once, then leave this alone." },
  tooling: { why: "npm runs the scripts of a package as it installs it, before you can read them.", fix: "Install Safe-Chain, which is free: npm install -g @aikidosec/safe-chain, then safe-chain setup." },
  outdated: { why: "The further behind, the harder the update on the day one of them has a vulnerability.", fix: "Update them when you have time to look at the site after it." },
  abandoned: { why: "Nobody is going to fix what is found in them.", fix: "Composer names a replacement for some of them. Move to it, or do without." },
  composer: { why: "Composer trusts what these settings tell it to.", fix: "Open composer.json and take the setting away, unless you know why it is there." },
  // ── WordPress ──
  "wp/core": { why: "The release notes say what was fixed, and with it how to get into a site that was not updated.", fix: (f) => `${fixedIn(f) || "Update WordPress."} Your theme, plugins and content stay as they are.` },
  "wp/core-update": { why: "This version has no known vulnerability. The next fix will be for the one after.", fix: (f) => fixedIn(f) || "Update WordPress." },
  "wp/hole": { why: "The release notes of the plugin speak of it, so anybody can know which sites still have it.", fix: (f) => fixedIn(f) || "Update it." },
  "wp/update": { why: "Nothing in the release notes speaks of security.", fix: (f) => fixedIn(f) || "Update it." },
  "wp/closed": { why: "WordPress.org takes a plugin down when its author does not fix a problem. It gets no updates, and WordPress does not tell you.", fix: "Deactivate it and delete it. Look for another plugin that does the same." },
  "wp/forgotten": { why: "Nobody has tried it with the WordPress of today, and nobody may be there when a problem is found.", fix: "Look for one that is looked after, before you need to." },
  "wp/changed": { why: "These files are never changed by hand or by a plugin. When they are, somebody usually got in.", fix: "Look at what is in them, then put the original ones back. Change the passwords if it was not you." },
  "wp/extra": { why: "WordPress did not come with these files. It is where a break-in hides what it needs to come back.", fix: "Look at what is in them. If it was not you, delete them, change every password, and look at the site online too." },
  "wp/salts": { why: "Whoever knows these keys can log in as anybody. The ones that come with WordPress are known to all.", fix: "Make new ones. Everybody has to log in again, and nothing else changes." },
  "wp/debug": { why: "An error shows paths, queries and sometimes passwords to whoever sees the page.", fix: "Online, set WP_DEBUG to false. Here it is how it should be." },
  "wp/log": { why: "wp-content/debug.log can be read from a browser.", fix: "Online, set WP_DEBUG_LOG to false, or to the path of a file outside the site." },
  "wp/edit": { why: "The theme and plugin editor turns the password of an administrator into the whole site.", fix: "Online, set DISALLOW_FILE_EDIT to true in wp-config.php." },
  // ── secrets ──
  secret: { why: "Whoever reads the code has it: with the repository, a copy, or the browser if it is JavaScript. Git keeps it even after you delete it.", fix: "Get a new key from the service and turn this one off. Put the new one in .env, and read it from there." },
  tracked: { why: "Whoever has the repository has it, now and in every old version.", fix: "Take it out of Git and put its name in .gitignore. Your file stays where it is. Then change the passwords that were in it." },
  gitignore: { why: "One git add by mistake, and they are in the repository for good.", fix: "Add these lines to .gitignore." },
  // ── settings ──
  "env/key": { why: "Without a key the sessions and everything encrypted can be forged.", fix: "Generate one." },
  "env/debug": { why: "An error page shows the code, the queries and the settings, passwords with them.", fix: "Online, set APP_DEBUG=false. Here it is how it should be." },
  "env/environment": { why: "Some packages are more open when they think they are on a developer's computer.", fix: "Online, set APP_ENV=production." },
  "env/cookie": { why: "On an open network, whoever reads the cookie is logged in.", fix: "Online, set SESSION_SECURE_COOKIE=true." },
  environment: { why: "It changes what the site lets others see.", fix: "Change it in the .env of the server." },
  writable: { why: "Any program on the computer can put its own code there. On a shared server, so can the neighbours.", fix: "Take the permission away from the others. The web server needs to be the owner, or in the group." },
  permissions: { why: "On a shared server, the neighbours can read it.", fix: "Leave it readable only to its owner." },
  cors: { why: "A page of another site can call this one as the person who is looking at it.", fix: "In config/cors.php, name the sites that may instead of *." },
  session: { why: "A script or an open network can take the session of who is logged in.", fix: "Correct it in config/session.php, or in .env." },
  ini: { why: "They make other problems worse. What counts is the PHP of the server.", fix: "Change them in the php.ini of the server." },
  // ── code ──
  hidden: { why: "Nobody hides their own code like this. It is how a break-in looks.", fix: "Do not run it. See when the file changed and what else changed that day, put the original back, and change every password." },
  backdoor: { why: "Whoever knows its address can do anything with the site.", fix: "Delete it if it is not yours. See what else changed that day, and change every password." },
  uploads: { why: "Pictures go there. A program there was usually put by somebody who should not have been able to.", fix: "Look at what is in it, then delete it. On the server, forbid PHP in the uploads folder." },
  command: { why: "A visitor can add a command of their own and run it on the server.", fix: "Use Process::run(['ls', $folder]) with the parts apart, or escapeshellarg() around each. Better still, do without a command." },
  include: { why: "A visitor can have any file of the server run or shown.", fix: "Choose from a list: match ($page) { 'about' => 'about.php', default => 'home.php' }." },
  sql: { why: "A visitor can read, change or delete the whole database.", fix: PARAMETERS },
  unserialize: { why: "An object made from outside can run code as it is made.", fix: "Use json_decode(). If you need unserialize(), give it ['allowed_classes' => false]." },
  upload: { why: "A file called x.php becomes a program of the site.", fix: "Make up the name yourself and check the type: $file->store('folder') in Laravel, wp_handle_upload() in WordPress." },
  path: { why: "With ../ a visitor can reach any file of the server.", fix: "Take only the name with basename(), or choose from a list of what may be asked for." },
  xxe: { why: "An XML file can have the server read its own files and send them.", fix: "Take LIBXML_NOENT and LIBXML_DTDLOAD away from the options." },
  xss: { why: "Whoever can write that text can run a script in the browser of who reads it, and act as them.", fix: "Use {{ $text }} in Blade, esc_html() in WordPress, htmlspecialchars() anywhere. If it has to be HTML, clean it before." },
  csrf: { why: "Another site can send this form in the name of who is logged in.", fix: "Add @csrf inside the form." },
  mass: { why: "A visitor can set fields you did not mean to offer, like is_admin.", fix: "List in $fillable what may be filled, and pass $request->validated() instead of all()." },
  redirect: { why: "A link that starts with your address can end on a page that asks for passwords.", fix: "Use redirect()->intended(), or check that the address is one of yours." },
  ssrf: { why: "A visitor can have the server ask for addresses only the server can reach.", fix: "Check the address against a list of hosts before asking." },
  tls: { why: "Anybody on the way can read and change what is exchanged.", fix: "Take withoutVerifying() or verify => false away. For a certificate of your own, give its path instead." },
  crypto: { why: "It can be undone with an ordinary computer.", fix: "Hash::make() for passwords, hash('sha256', …) for sums, Crypt for what you have to read again." },
  random: { why: "What rand() and mt_rand() give can be worked out from what came before.", fix: "Use Str::random(), random_int() or random_bytes()." },
  debug: { why: "It shows what is inside to whoever gets there, or stops the page.", fix: "Take it away." },
  sensitive: { why: "Who should not see it may.", fix: "Take it out of what is shown, or ask who is looking first." },
  public: { why: "Everything in public can be downloaded from a browser.", fix: "Move it out of public, or delete it." },
  other: { why: "A check of this project found it.", fix: "See what the check says." },
  // ── from outside ──
  "open/file": { why: "It is there for whoever asks, and it is the first thing they ask for.", fix: "Delete it or move it out of the public folder. For the whole project, the web root has to be public, and not the project." },
  "open/telescope": { why: "It shows every request with what was in it: passwords, tokens, queries.", fix: "Online, close it with Telescope::auth() in TelescopeServiceProvider, or set TELESCOPE_ENABLED=false." },
  "open/horizon": { why: "It shows every job with its data.", fix: "Online, close it with the viewHorizon gate in HorizonServiceProvider." },
  "open/ignition": { why: "With APP_DEBUG on, this page was used to run commands on thousands of sites.", fix: "Online, set APP_DEBUG=false, and install without the development packages: composer install --no-dev." },
  "open/users": { why: "With the names, only the passwords are left to guess.", fix: "Use long passwords, and limit the attempts. A security plugin can close this address." },
  headers: { why: "With them a browser stops by itself part of what goes wrong in a page.", fix: "Add them on the server, or in a middleware. Start with the first ones: they never break anything." },
  cookies: { why: "On an open network, or from a script, they can be taken.", fix: "Set Secure and HttpOnly. In Laravel, SESSION_SECURE_COOKIE=true." },
  powered: { why: "It says which vulnerabilities are worth trying.", fix: "Set expose_php = Off in the php.ini of the server." },
  certificate: { why: "Browsers refuse the site, and who is used to go on anyway does it also when it is not you.", fix: "Renew it. If it renews by itself, something stopped it: look at the log of the server." },
  plain: { why: "Whoever arrives without https is read by anybody on the way.", fix: "Have the server send http to https." },
};
const UNKNOWN: Rule = { why: "", fix: "" };

export function adviceOf(f: Finding): Advice {
  const rule = RULES[f.rule] ?? RULES[f.rule.replace(/^(checkpoint|code)\//, "")] ?? UNKNOWN;
  const say = (text: string | Say): string => (typeof text === "function" ? text(f) : text);
  return { why: say(rule.why), fix: say(rule.fix) };
}
export const isExplained = (rule: string): boolean => rule in RULES || rule.replace(/^(checkpoint|code)\//, "") in RULES;

/** A name that means only itself in a terminal. It comes from files others write. */
const PLAIN = /^(?!-)[@\w./][\w./@-]*$/;

export interface Command {
  label: string;
  /** What is typed in the terminal of the site. */
  run: string;
}
/** What fixes it by itself, where something does. */
export function commandOf(f: Finding): Command | null {
  const name = f.package?.name ?? f.place?.path ?? "";
  if (name && !PLAIN.test(name)) return null;
  switch (f.rule) {
    case "package":
      if (!f.package?.fixed) return null;
      return f.package.ecosystem === "npm" ? { label: "Update it", run: `npm update ${name}` } : { label: "Update it", run: `composer update ${name} --with-dependencies` };
    case "wp/hole":
    case "wp/update":
      return { label: "Update it", run: `wp ${f.package?.ecosystem === "theme" ? "theme" : "plugin"} update ${name}` };
    case "wp/core":
    case "wp/core-update":
      return { label: "Update WordPress", run: "wp core update" };
    case "wp/closed":
      return f.package?.ecosystem === "plugin" ? { label: "Deactivate it", run: `wp plugin deactivate ${name}` } : null;
    case "wp/changed":
      return { label: "Put the originals back", run: 'wp core download --skip-content --force --version="$(wp core version)"' };
    case "wp/salts":
      return { label: "Make new keys", run: "wp config shuffle-salts" };
    case "env/key":
      return { label: "Generate a key", run: "php artisan key:generate" };
    case "tracked":
      return { label: "Take it out of Git", run: `git rm --cached ${name}` };
    case "checkpoint/outdated":
      return { label: "Update them", run: "composer update" };
    default:
      return null;
  }
}
/** One command for all the packages that have a version without problems. */
export function updateAll(findings: readonly Finding[]): Command | null {
  const of = (ecosystem: string): string[] => findings.filter((f) => f.rule === "package" && f.package?.ecosystem === ecosystem && f.package.fixed && PLAIN.test(f.package.name)).map((f) => f.package?.name ?? "");
  const [composer, npm] = [of("Packagist"), of("npm")];
  if (composer.length + npm.length < 2) return null;
  const run = [composer.length ? `composer update ${[...new Set(composer)].join(" ")} --with-dependencies` : "", npm.length ? `npm update ${[...new Set(npm)].join(" ")}` : ""].filter(Boolean).join(" && ");
  return { label: "Update the packages", run };
}

const where = (f: Finding): string => (f.place ? ` in ${f.place.path}${f.place.line ? `:${f.place.line}` : ""}` : "");
/** What the assistant is asked, ready to be read before it is sent. */
export function askFor(findings: readonly Finding[]): string {
  const one = findings.length === 1 ? findings[0] : null;
  if (one) {
    const { why, fix } = adviceOf(one);
    return [`Fix this security problem: ${one.title}${where(one)}.`, one.detail ? `\n${one.detail}\n` : "", [why, fix].filter(Boolean).join(" "), "First check that it really is a problem here, and say so if it is not. Change only what is needed, and tell me what you changed."].filter(Boolean).join("\n");
  }
  return `Fix these security problems of the site, one at a time, the first ones first. Check that each really is a problem here, and say so if it is not. Change only what is needed, and tell me at the end what you changed.\n\n${findings.map((f, i) => `${i + 1}. ${f.title}${where(f)}${f.detail ? `: ${f.detail}` : ""}`).join("\n")}`;
}

/** A page of the site that has what is to be changed. */
export function pageOf(f: Finding): "env" | null {
  return f.rule.startsWith("env/") || ["wp/salts", "wp/debug", "wp/log", "wp/edit"].includes(f.rule) ? "env" : null;
}
