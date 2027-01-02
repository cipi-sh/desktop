/** Finds the description of an API: at the addresses where frameworks put it,
 *  in the page of a reader (Swagger UI, Redoc, Scalar…), or in the project. */
import type { Collection, Source } from "./model";
import { fromRoutes, fromWordPress, apiRoutes, isWordPress, readRoutes } from "./spec/others";
import { isSpec, parse, readSpec, toCollection, type Spec } from "./spec/read";

export interface Reach {
  /** Null when nothing answers. */
  get: (url: string) => Promise<{ status: number; body: string; url: string } | null>;
  /** A file of the project, or null. */
  read?: (path: string) => Promise<string | null>;
  /** What `php artisan …` printed, or null when it failed. */
  artisan?: (args: string[]) => Promise<string | null>;
}
export interface Found {
  type: Source["type"];
  title: string;
  /** `OpenAPI 3.1`, `WordPress`, `Laravel routes`. */
  format: string;
  version: string;
  count: number;
  from: string;
  spec: Spec | null;
  make: () => Collection;
}

/** Where the usual packages serve it, the likeliest first. */
export const ADDRESSES = [
  "/docs/api.json", "/docs?api-docs.json", "/docs/api-docs.json", "/api/documentation", "/docs.openapi", "/docs/openapi.yaml", "/openapi.json", "/openapi.yaml", "/swagger.json", "/api/openapi.json", "/api/docs.jsonopenapi",
  "/api/doc.json", "/api-docs", "/v3/api-docs", "/v2/api-docs", "/swagger/v1/swagger.json", "/api-json", "/api/schema/", "/api/swagger.json", "/wp-json/", "/docs", "/api/docs", "/docs/api", "/swagger",
];
/** Where they write it in the project. */
export const FILES = [
  "openapi.json", "openapi.yaml", "openapi.yml", "swagger.json", "swagger.yaml", "swagger.yml", "api.json", "docs/openapi.yaml", "docs/openapi.json", "docs/swagger.json", "public/openapi.json", "public/openapi.yaml",
  "public/docs/openapi.yaml", "public/swagger.json", "storage/api-docs/api-docs.json", "storage/app/scribe/openapi.yaml", "storage/app/private/scribe/openapi.yaml", "resources/openapi.yaml", "resources/swagger/openapi.json",
];

/** Where a reader's page takes its file from. */
export function linksIn(html: string, page: string): string[] {
  const found = [
    ...html.matchAll(/\b(?:spec-url|data-url|apiDescriptionUrl|data-spec-url)\s*=\s*["']([^"']+)["']/gi),
    ...html.matchAll(/\b(?:url|specUrl|spec_url|apiDescriptionUrl)["']?\s*:\s*["']([^"'\s]+)["']/g),
    ...html.matchAll(/Redoc\.init\(\s*["']([^"']+)["']/g),
    ...html.matchAll(/["']([^"'\s]*(?:openapi|swagger|api-docs)[^"'\s]*\.(?:json|ya?ml))["']/gi),
  ].map((m) => (m[1] ?? "").replace(/\\\//g, "/").replace(/&amp;/g, "&"));
  const whole = found.flatMap((at) => {
    try {
      const url = new URL(at, page);
      return /^https?:$/.test(url.protocol) && !/\.(css|js|png|svg|ico)$/i.test(url.pathname) ? [url.href] : [];
    } catch {
      return [];
    }
  });
  return [...new Set(whole)].slice(0, 6);
}

/** What a text is, when it describes an API. */
export async function understand(text: string, from: string, origin: string | null, site: string | null): Promise<Found | null> {
  const data = await parse(text);
  const source = (type: Source["type"], version: string): Source => ({ type, from, version, read_at: Date.now() });
  if (isSpec(data)) {
    const spec = readSpec(data);
    return { type: "openapi", title: spec.title, format: spec.format, version: spec.version, count: spec.operations.length, from, spec, make: () => toCollection(spec, { source: source("openapi", spec.version), origin, site }) };
  }
  if (isWordPress(data)) {
    const make = (): Collection => fromWordPress(data, { base: from.replace(/\/+$/, ""), site, source: source("wordpress", "") });
    return { type: "wordpress", title: make().name, format: "WordPress", version: "", count: make().items.reduce((n, i) => n + (i.kind === "folder" ? i.items.reduce((m, j) => m + (j.kind === "folder" ? j.items.length : 1), 0) : 1), 0), from, spec: null, make };
  }
  return null;
}

const AT_ONCE = 4;
async function inTurns<T>(list: readonly T[], each: (one: T) => Promise<void>): Promise<void> {
  const queue = [...list];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let one = queue.shift(); one !== undefined; one = queue.shift()) await each(one);
  }));
}

/** Everything found at an address and in the project of a site. */
export async function discover(at: string, reach: Reach, site: { name: string; laravel: boolean } | null = null): Promise<Found[]> {
  const found = new Map<string, Found>();
  // Without its own domain, a site of Cipi is at `http://localhost:8080/~shop.test`.
  const [origin = at] = /^https?:\/\/[^/?#]+(?:\/~[^/?#]+)?/.exec(at) ?? [];
  const keep = (one: Found | null): boolean => {
    if (!one) return false;
    // The same file is often at an address and in the project: the address says what the code does now.
    const key = `${one.title}/${one.version}`;
    const other = found.get(key);
    if (!other || (!/^https?:/.test(other.from) && /^https?:/.test(one.from)) || (other.count < one.count)) found.set(key, one);
    return true;
  };
  const asked = new Set<string>();
  const ask = async (url: string, deeper = 1): Promise<void> => {
    if (asked.has(url)) return;
    asked.add(url);
    const answer = await reach.get(url);
    if (!answer || answer.status !== 200 || !answer.body.trim()) return;
    const page = /^\s*<(!doctype|html|!--|\?xml)/i.test(answer.body);
    if (!page) return void keep(await understand(answer.body, answer.url, answer.url.startsWith(origin) ? origin : new URL(answer.url).origin, site?.name ?? null));
    if (!deeper || !/swagger|openapi|redoc|scalar|stoplight|elements-api|rapidoc/i.test(answer.body)) return;
    const links = linksIn(answer.body, answer.url);
    if (/swagger-initializer\.js/.test(answer.body)) {
      const script = await reach.get(new URL(/["']([^"']*swagger-initializer\.js[^"']*)["']/.exec(answer.body)?.[1] ?? "swagger-initializer.js", answer.url).href);
      if (script?.status === 200) links.push(...linksIn(script.body, answer.url));
    }
    for (const link of links) await ask(link, deeper - 1);
  };
  const path = at.slice(origin.length);
  if (path && path !== "/") await ask(at);
  if (!found.size) await inTurns(ADDRESSES, (a) => ask(origin + a));
  const { read, artisan } = reach;
  if (read) await inTurns(FILES, async (file) => {
    const text = await read(file);
    if (text) keep(await understand(text, file, origin, site?.name ?? null).catch(() => null));
  });
  if (!found.size && site?.laravel && artisan) {
    const routes = await artisan(["route:list", "--json"]).then((out) => (out ? apiRoutes(readRoutes(out)) : []), () => []);
    if (routes.length) {
      const make = (): Collection => fromRoutes(routes, { name: site.name, base: origin, site: site.name, source: { type: "routes", from: "php artisan route:list", version: "", read_at: Date.now() } });
      found.set("routes", { type: "routes", title: `Routes of ${site.name}`, format: "Laravel routes", version: "", count: routes.length, from: "php artisan route:list", spec: null, make });
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}
