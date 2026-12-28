import type { Exchange } from "../../api";
import { last } from "../words";

/** A page as the checks see it: the answer, and its HTML read once. */
export class Page {
  readonly doc: Document;
  readonly url: URL;
  /** Nobody but this computer sees it: what a server adds is not there. */
  readonly local: boolean;

  constructor(
    readonly answer: Exchange,
    localTld: string | null,
  ) {
    this.url = new URL(answer.url);
    this.doc = new DOMParser().parseFromString(answer.body, "text/html");
    const host = this.url.hostname;
    this.local =
      (!!localTld && host.endsWith(`.${localTld}`)) ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "[::1]" ||
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  }

  get secure(): boolean {
    return this.url.protocol === "https:";
  }

  /** The value of a header, or null. */
  header(name: string): string | null {
    return header(this.answer, name);
  }

  all<T extends Element = Element>(selector: string): T[] {
    return [...this.doc.querySelectorAll<T>(selector)];
  }

  one(selector: string): Element | null {
    return this.doc.querySelector(selector);
  }

  /** The content of a `<meta>`, by name or property. */
  meta(name: string): string | null {
    const found = this.all("meta").find((m) => (m.getAttribute("name") ?? m.getAttribute("property"))?.toLowerCase() === name);
    return found?.getAttribute("content")?.trim() || null;
  }

  /** An address of the page, made whole. Null for what is not one. */
  whole(address: string | null | undefined): URL | null {
    if (!address?.trim()) return null;
    try {
      const base = new URL(this.one("base[href]")?.getAttribute("href") ?? "", this.url);
      const url = new URL(address.trim(), base);
      return url.protocol === "http:" || url.protocol === "https:" ? url : null;
    } catch {
      return null;
    }
  }

  /** The hosts of others the page takes things from. */
  thirdParties(): string[] {
    const from = [
      ...this.all("script[src]").map((e) => e.getAttribute("src")),
      ...this.all("img[src]").map((e) => e.getAttribute("src")),
      ...this.all("iframe[src]").map((e) => e.getAttribute("src")),
      ...this.all('link[rel~="stylesheet"][href], link[rel~="preload"][href], link[rel~="preconnect"][href]').map((e) => e.getAttribute("href")),
    ];
    const hosts = from.map((a) => this.whole(a)?.hostname).filter((h): h is string => !!h && !sameSite(h, this.url.hostname));
    return [...new Set(hosts)].sort();
  }
}

/** The value of a header of an answer: the last one, if it came more times. */
export function header(answer: Exchange, name: string): string | null {
  const found = answer.headers.filter(([n]) => n.toLowerCase() === name.toLowerCase());
  return last(found)?.[1] ?? null;
}

/** `cdn.example.com` and `www.example.com` are the same site. The list of
 *  every public suffix is not here, so two labels are taken for one, which for
 *  `example.co.uk` errs on the side of "the same". */
export function sameSite(a: string, b: string): boolean {
  const end = (h: string): string => h.replace(/^www\./, "").split(".").slice(-2).join(".");
  return a === b || end(a) === end(b);
}

/** The names of some things, not all of them. */
export function some(list: readonly (string | null | undefined)[], most = 5): string[] {
  const clean = [...new Set(list.filter((v): v is string => !!v))];
  const cut = clean.slice(0, most).map((v) => (v.length > 120 ? `${v.slice(0, 117)}…` : v));
  return clean.length > most ? [...cut, `and ${clean.length - most} more`] : cut;
}
