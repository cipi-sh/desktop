import { Findings, type Finding } from "../findings";
import { some, type Page } from "./page";
import { isFile, type Probes } from "./probes";

/** What search engines and shared links make of the page. */
export function search(page: Page, probes: Probes): Finding[] {
  const f = new Findings();
  const { status } = page.answer;
  if (status >= 400) f.fail("status", `The page answers ${status} ${page.answer.reason}`.trimEnd(), { why: "Search engines leave it out.", weight: 6 });

  // The first one: an SVG may have a title of its own.
  const title = page.one("head > title, title")?.textContent?.trim() ?? "";
  if (!title) f.fail("title", "The page has no title", { fix: "Add a <title> that says what the page is.", weight: 4 });
  else if (/^(laravel|home|document|untitled|welcome|vite app)$/i.test(title)) f.warn("title", `The title is still "${title}"`, { fix: "Say what the page is: in Laravel the default comes from APP_NAME.", weight: 3 });
  else if (title.length > 65) f.warn("title", `The title is ${title.length} characters`, { why: "Search results cut it at about 60.", examples: [title], weight: 3 });
  else f.pass("title", "The title is there and fits", { examples: [title], weight: 3 });

  const description = page.meta("description");
  if (!description) f.warn("description", "There is no description", { why: "Search engines take a piece of the page of their choice.", fix: 'Add <meta name="description"> of up to 155 characters.', weight: 2 });
  else if (description.length < 50 || description.length > 170) f.warn("description", `The description is ${description.length} characters`, { fix: "Keep it between 50 and 155.", examples: [description], weight: 2 });
  else f.pass("description", "The description is there and fits", { weight: 2 });

  const robots = `${page.meta("robots") ?? ""} ${page.header("x-robots-tag") ?? ""}`;
  if (/noindex/i.test(robots)) {
    if (page.local) f.info("noindex", "The page asks not to be in search engines", { why: "Right while it is being made. Take it out when it is published." });
    else f.warn("noindex", "The page asks not to be in search engines", { why: "Right for a private page. A leftover on any other.", weight: 3 });
  }
  const canonical = page.one('link[rel~="canonical"]')?.getAttribute("href");
  if (!canonical) f.warn("canonical", "There is no canonical address", { why: "The same page at two addresses counts as two.", fix: '<link rel="canonical" href="{{ url()->current() }}">' });
  else if (page.whole(canonical)?.host !== page.url.host) {
    if (page.local) f.info("canonical", "The canonical address is on another host", { examples: [canonical] });
    else f.warn("canonical", "The canonical address is on another host", { why: "Search engines take that page instead of this one.", examples: [canonical], weight: 2 });
  } else f.pass("canonical", "The canonical address is there");

  const headings = page.all("h1");
  if (headings.length === 1) f.pass("h1", "There is one main heading");
  else f.warn("h1", headings.length ? `There are ${headings.length} main headings` : "There is no main heading", { fix: "Use one <h1> for the subject of the page." });

  const share = ["og:title", "og:description", "og:image", "og:url"].filter((name) => !page.meta(name));
  if (share.length === 4) f.warn("share", "A shared link has no card", { why: "Chats and social networks show only the address.", fix: "Add og:title, og:description, og:image and og:url." });
  else if (share.length) f.warn("share", "The card of a shared link is not complete", { examples: share });
  else f.pass("share", "A shared link has its card");
  if (page.meta("og:image")) {
    const image = page.meta("og:image") ?? "";
    if (!/^https?:\/\//i.test(image)) f.warn("share-image", "The picture of the card has no whole address", { fix: "Use asset(), so that it starts with https://", examples: [image] });
    else if (probes.shareImage === null || (probes.shareImage && probes.shareImage.status !== 200)) f.fail("share-image", "The picture of the card does not load", { examples: [image], weight: 2 });
    else if (/\.svg($|\?)/i.test(image)) f.warn("share-image", "The picture of the card is an SVG", { why: "Most networks do not show it.", fix: "Use a PNG or a JPEG of 1200 × 630." });
  }

  const broken = page.all('script[type="application/ld+json"]').filter((s) => !isJson(s.textContent ?? ""));
  if (broken.length) f.fail("structured", "The structured data cannot be read", { fix: "It has to be valid JSON: use @json or Js::from.", weight: 2 });
  else if (page.one('script[type="application/ld+json"]')) f.pass("structured", "The structured data can be read");

  if (isFile(probes.robots)) {
    if (blocksAll(probes.robots.body)) {
      if (page.local) f.info("robots", "robots.txt keeps everybody out");
      else f.fail("robots", "robots.txt keeps every search engine out", { fix: "Take out Disallow: / when the site is published.", weight: 5 });
    } else f.pass("robots", "robots.txt is there");
  } else f.warn("robots", "There is no robots.txt", { fix: "Publish one, with the address of the sitemap." });

  if (isFile(probes.sitemap) || /^sitemap:/im.test(probes.robots?.body ?? "")) f.pass("sitemap", "There is a sitemap");
  else f.warn("sitemap", "There is no sitemap", { fix: "Publish sitemap.xml and name it in robots.txt." });

  if (page.one('link[rel~="icon"]') || isFile(probes.favicon)) f.pass("icon", "There is an icon");
  else f.warn("icon", "There is no icon", { fix: "Add favicon.ico or an SVG icon." });

  const local = page.local ? [] : page.all("a[href], link[href], script[src], img[src]").map((e) => e.getAttribute("href") ?? e.getAttribute("src")).filter((a) => /^https?:\/\/(localhost|127\.0\.0\.1|[^/]+\.test)([:/]|$)/i.test(a ?? ""));
  if (local.length) f.fail("local-links", "The page points at your own computer", { why: "The links do not work for anybody else.", fix: "Set APP_URL to the published address, then php artisan config:cache.", examples: some(local), weight: 4 });
  return f.list;
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Whether `robots.txt` keeps every robot out of everything. */
export function blocksAll(robots: string): boolean {
  let forAll = false;
  let inAgents = false;
  for (const line of robots.split("\n")) {
    const [key, ...rest] = line.replace(/#.*/, "").split(":");
    const value = rest.join(":").trim();
    switch (key?.trim().toLowerCase()) {
      case "user-agent":
        // Several names in a row share the rules below them.
        forAll = inAgents ? forAll || value === "*" : value === "*";
        inAgents = true;
        break;
      case "disallow":
        inAgents = false;
        if (forAll && value === "/") return true;
        break;
      case "allow":
        inAgents = false;
        break;
    }
  }
  return false;
}
