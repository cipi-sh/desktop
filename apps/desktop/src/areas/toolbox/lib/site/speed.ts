import { bytes } from "../../lib/words";
import { Findings, type Finding } from "../findings";
import { some, type Page } from "./page";
import type { Probes } from "./probes";
import { lasts } from "./security";

/** What makes the page fast or slow, seen from its HTML and its answer. */
export function speed(page: Page, probes: Probes): Finding[] {
  const f = new Findings();
  const { first_byte: wait } = page.answer.timing;
  const slow = page.local ? "On this computer it also waits for the first run of PHP: check it twice." : "It includes the way from this computer to the server.";
  if (wait <= 400) f.pass("wait", `It answers in ${wait} ms`, { weight: 3 });
  else if (wait <= 1000) f.warn("wait", `It answers in ${wait} ms`, { why: slow, fix: "Look for slow queries, and cache what does not change.", weight: 3 });
  else f.fail("wait", `It answers in ${(wait / 1000).toFixed(1)} seconds`, { why: slow, fix: "Look for slow queries, and cache the configuration, the routes and what does not change.", weight: 3 });

  const hops = page.answer.hops.length;
  if (hops > 1) f.warn("redirects", `${hops} redirects before the page`, { why: "Each one is a round trip.", fix: "Go to the last address at once.", examples: page.answer.hops.map((h) => `${h.status} ${h.to}`), weight: 2 });
  else f.pass("redirects", hops ? "One redirect before the page" : "No redirect before the page");

  const { size, transferred } = page.answer;
  if (size > 500_000) f.fail("weight", `The HTML is ${bytes(size)}`, { why: "The browser reads all of it before the page is ready.", fix: "Move data and inline scripts out of the page, and split long lists.", weight: 2 });
  else if (size > 150_000) f.warn("weight", `The HTML is ${bytes(size)}`, { fix: "Move data and inline scripts out of the page.", weight: 2 });
  else f.pass("weight", `The HTML is ${bytes(size)}`, { weight: 2 });

  if (!page.local) {
    if (page.header("content-encoding")) f.pass("compression", `Compressed: ${bytes(transferred)} on the way`, { weight: 2 });
    else if (size > 1400) f.fail("compression", "The HTML is not compressed", { fix: "Turn on gzip or brotli in the web server.", weight: 2 });
    const version = page.answer.version;
    if (/HTTP\/[23]/.test(version)) f.pass("http", `It speaks ${version.replace(".0", "")}`);
    else f.warn("http", `It speaks ${version}`, { why: "HTTP/2 loads many files over one connection.", fix: "Turn on HTTP/2 in the web server." });
    if (probes.assets.length) {
      const short = probes.assets.filter((a) => !lasts(a.answer));
      if (short.length) f.warn("cache", "Scripts and styles are not kept for a week", { why: "Who comes back downloads them again.", fix: "Files with a hash in their name can be kept for a year: Cache-Control: public, max-age=31536000, immutable", examples: some(short.map((a) => a.url)), weight: 2 });
      else f.pass("cache", "Scripts and styles are kept by the browser", { weight: 2 });
    }
  }

  const blocking = page.all('head script[src]:not([async]):not([defer]):not([type="module"])');
  if (blocking.length) f.warn("blocking", blocking.length === 1 ? "A script stops the page while it loads" : `${blocking.length} scripts stop the page while they load`, { fix: "Add defer, or move them to the end of the body.", examples: some(blocking.map((s) => s.getAttribute("src"))), weight: 2 });
  else f.pass("blocking", "No script stops the page while it loads", { weight: 2 });

  const styles = page.all('head link[rel~="stylesheet"]').length;
  if (styles > 6) f.warn("styles", `${styles} style sheets before the page shows`, { fix: "Bundle them, for instance with Vite." });

  const pictures = page.all<HTMLImageElement>("img");
  if (pictures.length) {
    const loose = pictures.filter((i) => !(i.getAttribute("width") && i.getAttribute("height")) && !/aspect-ratio/.test(i.getAttribute("style") ?? ""));
    if (loose.length) f.warn("image-size", `${loose.length} of ${pictures.length} pictures do not say their size`, { why: "The page jumps when they arrive.", fix: "Give them width and height.", examples: some(loose.map((i) => i.getAttribute("src"))) });
    else f.pass("image-size", "Every picture says its size");
    const eager = pictures.slice(3).filter((i) => i.getAttribute("loading") !== "lazy");
    if (eager.length > 2) f.warn("image-lazy", `${eager.length} pictures load before they are seen`, { fix: 'Add loading="lazy" to the ones further down.', examples: some(eager.map((i) => i.getAttribute("src"))) });
  }
  const others = page.thirdParties();
  if (others.length > 8) f.warn("third-parties", `It takes files from ${others.length} other hosts`, { why: "Each one is a new connection, and one more to rely on.", examples: some(others, 8) });
  if (/cdn\.tailwindcss\.com|@tailwindcss\/browser/.test(page.answer.body)) f.warn("tailwind-cdn", "Tailwind is built in the browser", { why: "It is meant for trying things out: every visit builds the styles again.", fix: "Build it with Vite.", weight: 2 });
  if (/@vite\/client|:5173\//.test(page.answer.body)) {
    if (page.local) f.info("vite", "Scripts and styles come from the Vite server", { why: "The published page will have the built ones." });
    else f.fail("vite", "The page asks for the Vite server", { why: "The file public/hot was published, so scripts and styles do not load for anybody else.", fix: "Delete public/hot on the server, then npm run build.", weight: 6 });
  }
  return f.list;
}
