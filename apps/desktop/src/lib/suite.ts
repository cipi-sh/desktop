import type { PackageInfo, SitePackage, SitePackages } from "@/ipc/types";

/** An app of the suites that a person puts on a server of theirs. */
export interface SuiteApp {
  id: string;
  title: string;
  /** Catalogue key of what it does. */
  summaryKey: string;
  docs: string;
  /** The key of its connector in Servers → Providers, when it has one. */
  connector?: string;
}

/** The self-hosted apps, those whose panel Cipi Desktop can open first. */
export const SUITE_APPS: readonly SuiteApp[] = [
  { id: "mario", title: "Mario", summaryKey: "suite.apps.mario", docs: "https://mario.web.ap.it", connector: "mario" },
  { id: "johnny", title: "Johnny", summaryKey: "suite.apps.johnny", docs: "https://johnny.web.ap.it", connector: "johnny" },
  { id: "hub", title: "Hub", summaryKey: "suite.apps.hub", docs: "https://hub.web.ap.it", connector: "hub" },
  { id: "boogle", title: "Boogle", summaryKey: "suite.apps.boogle", docs: "https://boogle.web.ap.it", connector: "boogle" },
  { id: "hackly", title: "Hackly", summaryKey: "suite.apps.hackly", docs: "https://hackly.web.ap.it", connector: "hackly" },
  { id: "indiestats", title: "IndieStats", summaryKey: "suite.apps.indiestats", docs: "https://indiestats.web.ap.it", connector: "indiestats" },
  { id: "newsletter", title: "Newsletter", summaryKey: "suite.apps.newsletter", docs: "https://newsletter.web.ap.it", connector: "newsletter" },
  { id: "checkin", title: "Checkin", summaryKey: "suite.apps.checkin", docs: "https://checkin.web.ap.it" },
  { id: "studio", title: "Studio", summaryKey: "suite.apps.studio", docs: "https://studio.web.ap.it" },
];

/** What a site has first, then what it can take. */
export function installedFirst(packages: readonly SitePackage[]): { installed: SitePackage[]; available: SitePackage[] } {
  return {
    installed: packages.filter((p) => p.version !== undefined),
    available: packages.filter((p) => p.version === undefined),
  };
}

export interface PackageSites {
  info: PackageInfo;
  /** The sites that have it. */
  has: { site: string; version: string }[];
  /** The sites it can go into; `blocked` says why one has to wait. */
  takes: { site: string; blocked?: string }[];
}

/** The list the service gives by site, by package instead. */
export function byPackage(packages: readonly PackageInfo[], sites: readonly SitePackages[]): PackageSites[] {
  return packages.map((info) => {
    const of = sites.flatMap((s) => s.packages.filter((p) => p.id === info.id).map((p) => ({ site: s.site, p })));
    return {
      info,
      has: of.flatMap(({ site, p }) => (p.version === undefined ? [] : [{ site, version: p.version }])),
      takes: of.flatMap(({ site, p }) => (p.version === undefined ? [{ site, ...(p.blocked ? { blocked: p.blocked } : {}) }] : [])),
    };
  });
}

/** The page of a package in the site served at `url`. */
export function packagePage(url: string, page: string): string {
  return `${url.replace(/\/+$/, "")}${page}`;
}
