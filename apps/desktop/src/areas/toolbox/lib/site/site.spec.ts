import { describe, expect, it } from "vitest";

import type { Ask, Exchange } from "../../api";
import type { Finding } from "../findings";
import { checkSite, type SiteReport } from "./run";
import { blocksAll } from "./search";

const answer = (more: Partial<Exchange> = {}): Exchange => ({
  url: "https://shop.example.com/", hops: [], status: 200, reason: "OK", version: "HTTP/2.0", headers: [["content-type", "text/html"]], body: "", text: true,
  transferred: 100, size: 1000, cut: false, timing: { first_byte: 90, total: 120 },
  certificate: { subject: null, issuer: "Let's Encrypt", names: ["shop.example.com"], from: 0, until: Date.now() / 1000 + 60 * 86400, key: "EC 256", sha256: "", trusted: true, problem: null }, ...more,
});
const missing = answer({ status: 404, headers: [["content-type", "text/html"]] });

/** Runs the checks over canned answers: the page, and the files by path. */
async function check(page: Partial<Exchange>, files: Record<string, Partial<Exchange>> = {}): Promise<{ report: SiteReport; asked: Ask[]; get: (id: string) => Finding | undefined }> {
  const asked: Ask[] = [];
  const report = await checkSite(page.url ?? "https://shop.example.com/", "test", async (ask) => {
    asked.push(ask);
    if (asked.length === 1) return answer(page);
    const key = ask.url.startsWith("http://") ? ask.url : new URL(ask.url).pathname;
    return files[key] ? answer({ headers: [["content-type", "text/plain"]], ...files[key] }) : missing;
  });
  return { report, asked, get: (id) => report.groups.flatMap((g) => g.findings).find((f) => f.id === id) };
}

const GOOD = `<!doctype html><html lang="en"><head><title>Shop: shoes for the hills</title><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Shoes, laces and boots made in the hills, sent the same day all over Europe.">
<meta property="og:title" content="Shop"><meta property="og:description" content="Shoes"><meta property="og:image" content="https://shop.example.com/card.png"><meta property="og:url" content="https://shop.example.com/">
<link rel="canonical" href="https://shop.example.com/"><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/build/app.css"></head>
<body><main><h1>Shoes</h1><h2>New</h2><img src="/a.png" alt="A shoe" width="10" height="10"><a href="/privacy">Privacy</a></main></body></html>`;
const HEADERS: [string, string][] = [
  ["content-type", "text/html"], ["content-encoding", "gzip"], ["strict-transport-security", "max-age=31536000"], ["content-security-policy", "script-src 'self'; frame-ancestors 'self'"],
  ["x-content-type-options", "nosniff"], ["permissions-policy", "camera=()"], ["set-cookie", "shop_session=x; path=/; secure; httponly; samesite=lax"], ["set-cookie", "XSRF-TOKEN=x; path=/; secure; samesite=lax"],
];

describe("a site", () => {
  it("in order has nothing to fix", async () => {
    const { report } = await check({ body: GOOD, headers: HEADERS }, {
      "/robots.txt": { body: "User-agent: *\nDisallow:" }, "/sitemap.xml": {}, "/card.png": {}, "/build/app.css": { headers: [["cache-control", "public, max-age=31536000"]] },
      "http://shop.example.com/": { status: 301, hops: [{ url: "", status: 301, to: "https://shop.example.com/" }] },
    });
    expect(report.groups.flatMap((g) => g.findings).filter((f) => f.verdict === "fail" || f.verdict === "warn")).toEqual([]);
    expect(report.score).toBe(100);
    expect(report.title).toBe("Shop: shoes for the hills");
  });

  it("in disorder says what to do", async () => {
    const { get, report } = await check(
      {
        headers: [["content-type", "text/html"], ["x-powered-by", "PHP/8.3.1"], ["set-cookie", "s=1"]],
        body: `<html><head><title>Laravel</title><script src="http://cdn.example.net/a.js"></script><script src="https://www.googletagmanager.com/gtag/js?id=G-1"></script></head>
          <body><img src="/a.png"><form method="post"><input name="email"></form><a href="http://localhost/x"><svg></svg></a><button></button><h1>A</h1><h3>B</h3></body></html>`,
        timing: { first_byte: 1500, total: 1600 },
      },
      { "/robots.txt": { body: "User-agent: *\nDisallow: /" }, "/.env": { body: "APP_KEY=base64:x\n" } },
    );
    for (const id of ["exposed", "csp", "hsts", "mixed", "cookie-secure", "wait", "robots", "local-links", "alt", "labels", "names", "lang", "viewport", "trackers", "policy"]) expect(get(id)?.verdict, id).toBe("fail");
    for (const id of ["versions", "csrf", "title", "headings", "cookie-httponly"]) expect(get(id)?.verdict, id).toBe("warn");
    expect(get("exposed")?.examples).toEqual(["/.env"]);
    expect(report.score).toBeLessThan(40);
  });

  it("a page that answers to every address exposes nothing", async () => {
    const page = { body: GOOD, headers: HEADERS };
    const { get } = await check(page, { "/.env": { ...page, status: 200 }, "/.git/HEAD": { ...page, status: 200 } });
    expect(get("exposed")?.verdict).toBe("pass");
  });

  it("on this computer is not judged for what the server adds", async () => {
    const { get, report, asked } = await check({ url: "https://shop.test/", body: `${GOOD}<script type="module" src="http://localhost:5173/@vite/client"></script>`, headers: [["content-type", "text/html"]] });
    expect(report.local).toBe(true);
    for (const id of ["hsts", "redirect", "compression", "certificate", "http"]) expect(get(id), id).toBeUndefined();
    expect(get("transport")?.verdict).toBe("info");
    expect(get("vite")?.verdict).toBe("info");
    expect(asked.some((a) => a.url.startsWith("http://"))).toBe(false);
  });

  it("robots.txt keeps out who it names", () => {
    expect(blocksAll("User-agent: *\nDisallow: /")).toBe(true);
    expect(blocksAll("User-agent: Bad\nUser-agent: *\nDisallow: / # all")).toBe(true);
    expect(blocksAll("User-agent: Bad\nDisallow: /\n\nUser-agent: *\nDisallow: /admin")).toBe(false);
    expect(blocksAll("User-agent: *\nDisallow:\nAllow: /")).toBe(false);
  });
});
