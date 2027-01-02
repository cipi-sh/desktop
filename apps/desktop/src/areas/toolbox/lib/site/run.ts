import { request, type Exchange } from "../../api";
import { score, type Group } from "../findings";
import { access } from "./access";
import { Page } from "./page";
import { EXPOSED, isFile, type Probes } from "./probes";
import { privacy } from "./privacy";
import { search } from "./search";
import { security } from "./security";
import { speed } from "./speed";

export interface SiteReport {
  /** What was asked. */
  asked: string;
  at: Date;
  answer: Exchange;
  local: boolean;
  title: string;
  groups: Group[];
  score: number | null;
}

const BROWSER: [string, string][] = [["Accept", "text/html,application/xhtml+xml,*/*;q=0.8"], ["Accept-Language", "en;q=0.8,*;q=0.5"]];

type Asker = typeof request;

/** Runs every check of a page, and tells what it is at. `ask` is replaced in the
 *  specs. */
export async function checkSite(address: string, localTld: string | null, ask: Asker = request, tell: (step: string) => void = () => undefined): Promise<SiteReport> {
  tell("Reading the page");
  const answer = await ask({ url: address, follow: true, headers: BROWSER });
  const page = new Page(answer, localTld);
  tell("Looking at its files, and for the ones that should not be public");
  const probes = await probe(page, ask);
  const groups: Group[] = [
    { id: "security", title: "Security", findings: security(page, probes) },
    { id: "speed", title: "Speed", findings: speed(page, probes) },
    { id: "search", title: "Search and sharing", findings: search(page, probes) },
    { id: "access", title: "Accessibility", findings: access(page) },
    { id: "privacy", title: "Privacy", findings: privacy(page) },
  ];
  return {
    asked: address,
    at: new Date(),
    answer,
    local: page.local,
    title: page.one("title")?.textContent?.trim() || page.url.host,
    groups,
    score: score(groups.flatMap((g) => g.findings)),
  };
}

async function probe(page: Page, ask: Asker): Promise<Probes> {
  const get = (path: string, method = "GET"): Promise<Exchange | null> => ask({ url: new URL(path, page.url).href, method, follow: true }).catch(() => null);
  const sameHost = (address: string | null): string | null => {
    const url = page.whole(address);
    return url && url.host === page.url.host ? url.href : null;
  };
  const files = [
    ...page.all('link[rel~="stylesheet"][href]').map((e) => sameHost(e.getAttribute("href"))),
    ...page.all("script[src]").map((e) => sameHost(e.getAttribute("src"))),
  ].filter((a): a is string => !!a);
  const picture = page.whole(page.meta("og:image"))?.href;
  const plain = page.secure && !page.local ? `http://${page.url.host}${page.url.pathname}` : null;

  const [robots, sitemap, securityTxt, favicon, shareImage, plainAnswer, assets, exposed] = await Promise.all([
    get("/robots.txt"),
    get("/sitemap.xml", "HEAD"),
    page.local ? null : get("/.well-known/security.txt"),
    page.one('link[rel~="icon"]') ? null : get("/favicon.ico", "HEAD"),
    picture ? get(picture, "HEAD") : undefined,
    plain ? ask({ url: plain, method: "HEAD", follow: false }).catch(() => null) : undefined,
    page.local ? [] : Promise.all([...new Set(files)].slice(0, 6).map(async (url) => ({ url, answer: await get(url, "HEAD") }))),
    Promise.all(EXPOSED.map(async (file) => ({ ...file, answer: await get(file.path) }))),
  ]);
  return {
    robots,
    sitemap,
    securityTxt,
    favicon,
    shareImage,
    plain: plainAnswer,
    assets: assets.flatMap(({ url, answer }) => (isFile(answer) ? [{ url, answer }] : [])),
    exposed: exposed.filter((e) => e.answer?.status === 200 && e.is(e.answer.body)).map(({ path, what }) => ({ path, what })),
  };
}
