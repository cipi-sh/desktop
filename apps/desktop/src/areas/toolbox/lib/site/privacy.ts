import { Findings, type Finding } from "../findings";
import { some, type Page } from "./page";

/** Who learns that somebody opened the page. */
const TRACKERS: readonly [RegExp, string][] = [
  [/googletagmanager\.com\/gtm/i, "Google Tag Manager"],
  [/google-analytics\.com|googletagmanager\.com\/gtag|gtag\(/i, "Google Analytics"],
  [/doubleclick\.net|googlesyndication\.com|googleadservices\.com/i, "Google Ads"],
  [/connect\.facebook\.net|fbq\(/i, "Meta Pixel"],
  [/analytics\.tiktok\.com/i, "TikTok Pixel"],
  [/snap\.licdn\.com/i, "LinkedIn Insight"],
  [/clarity\.ms/i, "Microsoft Clarity"],
  [/static\.hotjar\.com/i, "Hotjar"],
  [/js\.hs-scripts\.com|hs-analytics/i, "HubSpot"],
  [/bat\.bing\.com/i, "Bing Ads"],
];

const EMBEDS: readonly [RegExp, string, string][] = [
  [/youtube\.com\/embed/i, "YouTube", "Use youtube-nocookie.com, or load it after a click."],
  [/google\.com\/maps\/embed|maps\.googleapis\.com/i, "Google Maps", "Load it after a click, or show a picture of the map."],
  [/google\.com\/recaptcha|gstatic\.com\/recaptcha/i, "reCAPTCHA", "Load it only where there is a form."],
];

const BANNERS: readonly [RegExp, string][] = [
  [/iubenda/i, "iubenda"],
  [/cookiebot/i, "Cookiebot"],
  [/onetrust|cookielaw\.org/i, "OneTrust"],
  [/cookieyes/i, "CookieYes"],
  [/usercentrics/i, "Usercentrics"],
  [/didomi/i, "Didomi"],
  [/tarteaucitron/i, "tarteaucitron"],
  [/klaro/i, "Klaro"],
  [/complianz/i, "Complianz"],
  [/cookieconsent/i, "Cookie Consent"],
];

const TRACKING_COOKIE = /^(_ga|_gid|_gat|_fbp|_fbc|_gcl|IDE|NID|_uet|_hj|_clck|_clsk|hubspotutk|__hs)/i;

const matching = (list: readonly [RegExp, string][], text: string): string[] => list.filter(([is]) => is.test(text)).map(([, name]) => name);

/** What the page tells others about who opens it. It reads the HTML: it is not
 *  legal advice, and says so. */
export function privacy(page: Page): Finding[] {
  const f = new Findings();
  const { body } = page.answer;
  // `type="text/plain"` is how banners hold a script back until there is consent.
  const running = page.all("script").filter((s) => !/^text\/plain$/i.test(s.getAttribute("type") ?? "")).map((s) => `${s.getAttribute("src") ?? ""} ${s.textContent ?? ""}`).join("\n");
  const trackers = matching(TRACKERS, running);
  const banner = matching(BANNERS, body)[0];
  if (trackers.length && banner) f.warn("trackers", "Trackers are in the page before consent", { why: `${banner} is there, but these scripts are not held back in the HTML.`, fix: "Check in the browser that they start only after a yes.", examples: trackers, weight: 3 });
  else if (trackers.length) f.fail("trackers", "Trackers start without asking", { why: "In the European Union they need a yes first.", fix: "Ask before loading them, or count visits without cookies.", examples: trackers, weight: 5 });
  else f.pass("trackers", "No known tracker starts with the page", { weight: 3 });
  if (banner) f.pass("banner", `There is a consent banner: ${banner}`);

  const cookies = page.answer.headers.filter(([n]) => n.toLowerCase() === "set-cookie").map(([, v]) => v.split("=")[0]?.trim() ?? "").filter((n) => TRACKING_COOKIE.test(n));
  if (cookies.length) f.fail("cookies", "Tracking cookies come with the first page", { fix: "Set them only after a yes.", examples: some(cookies), weight: 3 });

  if (/fonts\.(googleapis|gstatic)\.com/i.test(body)) f.warn("fonts", "The fonts come from Google", { why: "The address of every visitor goes there.", fix: "Serve them yourself, or from fonts.bunny.net.", weight: 2 });
  if (/gravatar\.com\/avatar/i.test(body)) f.warn("gravatar", "Pictures of people come from Gravatar", { why: "The hash of their e-mail is in the address.", fix: "Fetch them on the server." });
  for (const [is, name, fix] of EMBEDS) if (is.test(body)) f.warn(`embed-${name}`, `${name} is in the page`, { why: "It learns of every visit, also of who does not use it.", fix });

  const links = page.all("a[href]").map((a) => `${a.textContent ?? ""} ${a.getAttribute("href") ?? ""}`);
  if (links.some((l) => /privacy|datenschutz|confidentialit|privacidad/i.test(l))) f.pass("policy", "The privacy policy is linked", { weight: 2 });
  else if (page.all("form").length || trackers.length) f.fail("policy", "There is no link to a privacy policy", { why: "The page collects something from who visits it.", fix: "Link it in the footer of every page.", weight: 2 });
  else f.warn("policy", "There is no link to a privacy policy", { fix: "Link it in the footer of every page.", weight: 2 });

  const others = page.thirdParties();
  if (others.length) f.info("hosts", others.length === 1 ? "One other host learns of the visit" : `${others.length} other hosts learn of the visit`, { examples: some(others, 12) });
  else f.pass("hosts", "Nobody else learns of the visit", { weight: 2 });
  f.info("legal", "This reads the HTML and is not legal advice", { why: "What starts later, by a script or a tag manager, is not seen." });
  return f.list;
}
