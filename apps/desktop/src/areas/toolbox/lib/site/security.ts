import type { Exchange } from "../../api";
import { Findings, type Finding } from "../findings";
import { header, some, type Page } from "./page";
import { isFile, type Probes } from "./probes";

const DAY = 86400;
const LATER = "A server adds this, not the application: look again at the published address.";

/** How the page is protected, on the way and in the browser. */
export function security(page: Page, probes: Probes, now = Date.now()): Finding[] {
  const f = new Findings();
  transport(f, page, probes, now);
  headers(f, page);
  contents(f, page);
  cookies(f, page.answer, page.secure);

  if (probes.exposed.length) {
    f.fail("exposed", probes.exposed.length === 1 ? "A private file can be read by anybody" : `${probes.exposed.length} private files can be read by anybody`, {
      why: `It gives away ${probes.exposed.map((e) => e.what).join("; ")}.`,
      fix: "Serve only the public folder of the project, and change every password that was in there.",
      examples: probes.exposed.map((e) => e.path),
      weight: 8,
    });
  } else f.pass("exposed", "No private file among the usual ones can be read", { weight: 4 });

  if (/Whoops, looks like something went wrong|Illuminate\\|sf-dump|window\.data\s*=\s*\{"report"/.test(page.answer.body) && page.answer.status >= 500) {
    f.fail("debug", "The page shows the error with its code", {
      why: "Whoever sees it reads paths, queries and settings.",
      fix: page.local ? "Fine here. Check that APP_DEBUG is false where the site is published." : "Set APP_DEBUG=false, then php artisan config:cache.",
      weight: page.local ? 1 : 6,
    });
  }
  if (!page.local) {
    if (isFile(probes.securityTxt)) f.pass("security-txt", "There is a security.txt");
    else f.info("security-txt", "There is no security.txt", { why: "It says who to write to about a security problem.", fix: "Publish /.well-known/security.txt with a Contact and an Expires." });
  }
  return f.list;
}

function transport(f: Findings, page: Page, probes: Probes, now: number): void {
  if (page.secure) f.pass("https", "It comes over HTTPS", { weight: 4 });
  else if (page.local) f.info("https", "It comes over HTTP", { fix: "Turn on HTTPS for the site to work as where it will be published: cookies and some functions of the browser differ." });
  else f.fail("https", "It comes over HTTP", { why: "Anybody on the way reads and changes it, and browsers say it is not secure.", fix: "Install a certificate, and redirect HTTP to HTTPS.", weight: 6 });

  if (page.local) {
    f.info("transport", "Redirect to HTTPS, HSTS and compression are not judged here", { why: LATER });
    return;
  }
  if (page.secure && probes.plain !== undefined) {
    const to = probes.plain?.hops[0]?.to ?? "";
    if (!probes.plain) f.info("redirect", "Port 80 does not answer");
    else if (to.startsWith("https://")) f.pass("redirect", "HTTP goes to HTTPS", { weight: 2 });
    else f.fail("redirect", "HTTP does not go to HTTPS", { why: "Who types the address without https stays on the page anybody can change.", fix: "Answer HTTP with a 301 to the same address over HTTPS.", weight: 3 });
  }
  const hsts = page.header("strict-transport-security");
  if (page.secure) {
    const age = Number(/max-age=("?)(\d+)/i.exec(hsts ?? "")?.[2] ?? 0);
    if (!hsts) f.fail("hsts", "Strict-Transport-Security is missing", { why: "The browser tries HTTP first on every visit.", fix: "Send: Strict-Transport-Security: max-age=31536000; includeSubDomains", weight: 2 });
    else if (age < 180 * DAY) f.warn("hsts", "Strict-Transport-Security lasts too little", { why: `${Math.round(age / DAY)} days.`, fix: "Use a max-age of a year: 31536000.", weight: 2 });
    else f.pass("hsts", "Strict-Transport-Security is on", { weight: 2 });
  }
  const certificate = page.answer.certificate;
  if (certificate) {
    const left = Math.floor((certificate.until - now / 1000) / DAY);
    if (left < 0) f.fail("certificate", "The certificate has expired", { fix: "Renew it.", weight: 6 });
    else if (left < 15) f.warn("certificate", `The certificate ends in ${left} ${left === 1 ? "day" : "days"}`, { why: "One that renews by itself would have done it by now.", fix: "Look at why it was not renewed.", weight: 3 });
    else f.pass("certificate", `The certificate lasts ${left} more days`, { weight: 2 });
  }
}

function headers(f: Findings, page: Page): void {
  const csp = page.header("content-security-policy") ?? page.meta("content-security-policy");
  if (csp) {
    const scripts = directive(csp, "script-src") ?? directive(csp, "default-src") ?? "";
    const guarded = /'nonce-|'sha(256|384|512)-|'strict-dynamic'/.test(scripts);
    const loose = [
      !guarded && scripts.includes("'unsafe-inline'") ? "'unsafe-inline'" : null,
      scripts.includes("'unsafe-eval'") ? "'unsafe-eval'" : null,
      /(^|\s)(\*|https?:|data:)(\s|$)/.test(scripts) ? "scripts from anywhere" : null,
      scripts ? null : "no script-src",
    ].filter((v): v is string => !!v);
    if (loose.length) f.warn("csp", "Content-Security-Policy lets dangerous scripts through", { why: "Injected code would run all the same.", fix: "Give your own inline scripts a nonce and drop what is listed.", examples: loose, weight: 3 });
    else f.pass("csp", "Content-Security-Policy is on", { weight: 3 });
  } else if (page.header("content-security-policy-report-only")) {
    f.warn("csp", "Content-Security-Policy only reports", { fix: "When the reports are clean, send it as Content-Security-Policy.", weight: 3 });
  } else f.fail("csp", "Content-Security-Policy is missing", { why: "Nothing stops a script somebody manages to put in the page.", fix: "Start with Content-Security-Policy-Report-Only, then turn it on.", weight: 3 });

  if (/nosniff/i.test(page.header("x-content-type-options") ?? "")) f.pass("nosniff", "X-Content-Type-Options is on");
  else f.fail("nosniff", "X-Content-Type-Options is missing", { why: "The browser may run a file for what it is not.", fix: "Send: X-Content-Type-Options: nosniff" });

  if (page.header("x-frame-options") || (csp && directive(csp, "frame-ancestors") !== null)) f.pass("framing", "Other sites cannot frame the page", { weight: 2 });
  else f.fail("framing", "Any site can frame the page", { why: "It can be shown under something else, to have it clicked.", fix: "Send: X-Frame-Options: SAMEORIGIN, or frame-ancestors in the CSP.", weight: 2 });

  const referrer = page.header("referrer-policy") ?? page.meta("referrer");
  if (!referrer) f.info("referrer", "Referrer-Policy is not set", { why: "Browsers use strict-origin-when-cross-origin, which is a good one." });
  else if (/unsafe-url|no-referrer-when-downgrade/i.test(referrer)) f.warn("referrer", "Referrer-Policy tells other sites the whole address", { fix: "Send: Referrer-Policy: strict-origin-when-cross-origin" });
  else f.pass("referrer", "Referrer-Policy is on");

  if (page.header("permissions-policy")) f.pass("permissions", "Permissions-Policy is on");
  else f.warn("permissions", "Permissions-Policy is missing", { why: "What the page embeds can ask for the camera, the microphone or the position.", fix: "Send: Permissions-Policy: camera=(), microphone=(), geolocation=()" });

  const told = ["server", "x-powered-by", "x-aspnet-version", "x-generator"].map((name) => [name, page.header(name)] as const).filter(([, value]) => value && /\d/.test(value));
  if (told.length) f.warn("versions", "The answer tells the versions of its software", { why: "It helps whoever looks for one with a known hole.", fix: "Turn them off: expose_php = Off in PHP, server_tokens off in nginx.", examples: told.map(([name, value]) => `${name}: ${value}`) });
  else f.pass("versions", "The answer tells no version of its software");
}

function directive(csp: string, name: string): string | null {
  const found = csp.split(";").map((d) => d.trim()).find((d) => d.toLowerCase().split(/\s+/)[0] === name);
  return found === undefined ? null : found.slice(name.length).trim();
}

function contents(f: Findings, page: Page): void {
  if (page.secure) {
    const plain = (selector: string, attribute: string): (string | null)[] => page.all(selector).map((e) => e.getAttribute(attribute)).filter((a) => a?.trim().toLowerCase().startsWith("http://"));
    const active = [...plain("script[src]", "src"), ...plain('link[rel~="stylesheet"][href]', "href"), ...plain("iframe[src]", "src"), ...plain("form[action]", "action")];
    const passive = [...plain("img[src]", "src"), ...plain("video[src], audio[src], source[src]", "src")];
    if (active.length) f.fail("mixed", "Scripts, styles or forms go over HTTP", { why: "Browsers block them, and a form would send what was typed in the clear.", fix: "Use https:// in their addresses.", examples: some(active), weight: 3 });
    else if (passive.length) f.warn("mixed", "Pictures or media come over HTTP", { fix: "Use https:// in their addresses.", examples: some(passive), weight: 2 });
    else f.pass("mixed", "Everything in the page comes over HTTPS", { weight: 2 });
  }
  const loose = page.all('script[src]:not([integrity]), link[rel~="stylesheet"][href]:not([integrity])').map((e) => page.whole(e.getAttribute("src") ?? e.getAttribute("href"))).filter((u) => u && /(^|\.)(jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|bootstrapcdn\.com|code\.jquery\.com)$/.test(u.hostname));
  if (loose.length) f.warn("integrity", "Files of a public CDN come without a checksum", { why: "If the CDN is tampered with, so is the page.", fix: "Add integrity and crossorigin, or serve them yourself.", examples: some(loose.map((u) => u?.href)) });

  const blank = page.all('form[method="post" i]').filter((form) => !form.querySelector('[name="_token"], [name*="csrf" i], [name="_wpnonce"], [name="authenticity_token"]') && page.whole(form.getAttribute("action") ?? page.url.href)?.host === page.url.host);
  if (blank.length && !page.meta("csrf-token")) f.warn("csrf", blank.length === 1 ? "A form has no CSRF token" : `${blank.length} forms have no CSRF token`, { why: "Another site could send it for whoever is signed in.", fix: "Add @csrf inside the form.", weight: 2 });
}

function cookies(f: Findings, answer: Exchange, secure: boolean): void {
  const set = answer.headers.filter(([name]) => name.toLowerCase() === "set-cookie").map(([, value]) => value);
  if (!set.length) return;
  const name = (cookie: string): string => cookie.split("=")[0]?.trim() ?? "";
  const without = (word: RegExp): string[] => set.filter((c) => !word.test(c)).map(name);
  // Scripts have to read this one: it is how Laravel gives them the token.
  const readable = without(/;\s*httponly/i).filter((n) => n.toUpperCase() !== "XSRF-TOKEN");
  const plain = secure ? without(/;\s*secure/i) : [];
  const open = without(/;\s*samesite/i);
  if (readable.length) f.warn("cookie-httponly", "Scripts can read some cookies", { why: "If one of them keeps a session, a script in the page can steal it.", fix: "Set HttpOnly, unless your own scripts need them.", examples: some(readable), weight: 2 });
  if (plain.length) f.fail("cookie-secure", "Some cookies also go over HTTP", { fix: "Set Secure: in Laravel, SESSION_SECURE_COOKIE=true.", examples: some(plain), weight: 2 });
  if (open.length) f.warn("cookie-samesite", "Some cookies do not say SameSite", { fix: "Set SameSite=Lax, or None with Secure when other sites must send them.", examples: some(open) });
  if (!readable.length && !plain.length && !open.length) f.pass("cookies", "The cookies are guarded", { weight: 2 });
}

/** A file kept for a week or more. */
export function lasts(answer: Exchange): boolean {
  const cache = header(answer, "cache-control") ?? "";
  if (/no-store|no-cache/i.test(cache)) return false;
  if (/immutable/i.test(cache)) return true;
  const age = Number(/(?:s-maxage|max-age)=(\d+)/i.exec(cache)?.[1] ?? 0);
  const expires = Date.parse(header(answer, "expires") ?? "");
  return age >= 7 * DAY || (!cache && expires - Date.now() >= 7 * DAY * 1000);
}
