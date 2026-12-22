import {
  Activity,
  ChartColumn,
  ChartLine,
  Cloud,
  CloudCog,
  Code,
  FileCode,
  FileLock,
  Gauge,
  GitBranch,
  Globe,
  HeartPulse,
  KeyRound,
  Lock,
  PackageSearch,
  Puzzle,
  Rocket,
  Route,
  ScanSearch,
  ScrollText,
  ShieldCheck,
  SquareTerminal,
  Terminal,
  Wand2,
  Zap,
} from "lucide-vue-next";
import type { Component } from "vue";

import { appType, hasReleases, isLaravel, isNode, isOctane, previewOf, type App } from "./app";

/**
 * The sections of an app's page, once: the page's own navigation and the
 * palette are made from this list, in this order.
 */
export interface AppSectionDef {
  /** Its place in the address: `/servers/:server/apps/:app/:name`. */
  name: string;
  label: string;
  group: string;
  icon: Component;
  /** Other words one would look for it with. */
  keywords: string;
  /** Which apps have it; all of them without one. */
  when?: (app: App) => boolean;
  view: () => Promise<unknown>;
}

export const APP_SECTIONS: readonly AppSectionDef[] = [
  { name: "overview", label: "Overview", group: "", icon: Gauge, keywords: "status details clone suspend delete", view: () => import("./sections/OverviewSection.vue") },
  { name: "logs", label: "Logs", group: "", icon: ScrollText, keywords: "log errors nginx laravel", view: () => import("./sections/LogsSection.vue") },
  { name: "health", label: "Health", group: "Monitoring", icon: HeartPulse, keywords: "scheduler queue processes", view: () => import("./sections/HealthSection.vue") },
  { name: "metrics", label: "Metrics", group: "Monitoring", icon: ChartLine, keywords: "cpu memory requests", view: () => import("./sections/MetricsSection.vue") },
  { name: "traffic", label: "Traffic", group: "Monitoring", icon: Activity, keywords: "visitors requests statuses", view: () => import("./sections/TrafficSection.vue") },
  { name: "analytics", label: "Analytics", group: "Monitoring", icon: ChartColumn, keywords: "visitors months", view: () => import("./sections/AnalyticsSection.vue") },
  { name: "domains", label: "Domains and SSL", group: "Web", icon: Globe, keywords: "certificate alias https wildcard", view: () => import("./sections/DomainsSection.vue") },
  { name: "routing", label: "Routing", group: "Web", icon: Route, keywords: "redirect proxy nginx", view: () => import("./sections/RoutingSection.vue") },
  { name: "cache", label: "Cache", group: "Web", icon: Zap, keywords: "page cache valkey redis object", when: (app) => !isNode(app), view: () => import("./sections/CacheSection.vue") },
  { name: "optimizer", label: "Optimizer", group: "Web", icon: Wand2, keywords: "seo images translations rules", view: () => import("./sections/OptimizerSection.vue") },
  { name: "deploy", label: "Deploy", group: "Deploy", icon: Rocket, keywords: "release rollback webhook branch", view: () => import("./sections/DeploySection.vue") },
  { name: "previews", label: "Previews", group: "Deploy", icon: GitBranch, keywords: "branch preview pull request", when: (app) => hasReleases(app) && !!app.repository && previewOf(app) === null, view: () => import("./sections/PreviewsSection.vue") },
  { name: "yml", label: "cipi.yml", group: "Deploy", icon: FileCode, keywords: "file configuration", view: () => import("./sections/YmlSection.vue") },
  { name: "env", label: "Environment", group: "Configuration", icon: FileLock, keywords: "env variables secrets", when: hasReleases, view: () => import("./sections/EnvSection.vue") },
  { name: "php", label: "PHP", group: "Configuration", icon: Code, keywords: "php.ini memory upload limits version", when: (app) => !isNode(app) && !["laravel-rust", "laravel-go"].includes(appType(app)), view: () => import("./sections/PhpSection.vue") },
  { name: "octane", label: "Octane", group: "Configuration", icon: Gauge, keywords: "swoole frankenphp roadrunner workers", when: isOctane, view: () => import("./sections/OctaneSection.vue") },
  { name: "authjson", label: "Composer auth", group: "Configuration", icon: KeyRound, keywords: "auth.json private packages token", when: (app) => !isNode(app), view: () => import("./sections/ComposerAuthSection.vue") },
  { name: "shield", label: "Shield", group: "Security", icon: ShieldCheck, keywords: "waf rate limit ip bots block", view: () => import("./sections/ShieldSection.vue") },
  { name: "scanner", label: "Security scanner", group: "Security", icon: ScanSearch, keywords: "vulnerabilities issues reports", view: () => import("./sections/ScannerSection.vue") },
  { name: "sbom", label: "SBOM", group: "Security", icon: PackageSearch, keywords: "cyclonedx spdx dependencies", view: () => import("./sections/SbomSection.vue") },
  { name: "access", label: "Access", group: "Security", icon: Lock, keywords: "ssh sftp password basic auth", view: () => import("./sections/AccessSection.vue") },
  { name: "aws", label: "AWS", group: "Cloud", icon: Cloud, keywords: "ses s3 mail files", when: (app) => ["laravel", "symfony", "wordpress", "custom"].includes(appType(app)), view: () => import("./sections/AwsSection.vue") },
  { name: "serverless", label: "Lambda", group: "Cloud", icon: CloudCog, keywords: "bref aws serverless", when: isLaravel, view: () => import("./sections/LambdaSection.vue") },
  { name: "wordpress", label: "WordPress", group: "Tools", icon: Puzzle, keywords: "plugins themes core updates", when: (app) => ["wordpress", "custom"].includes(appType(app)), view: () => import("./sections/WordpressSection.vue") },
  { name: "artisan", label: "Artisan", group: "Tools", icon: SquareTerminal, keywords: "command tinker migrate", when: isLaravel, view: () => import("./sections/ArtisanSection.vue") },
  { name: "run", label: "Commands", group: "Tools", icon: Terminal, keywords: "shell composer npm run", view: () => import("./sections/CommandsSection.vue") },
];

/** The sections an app has, in their groups. */
export function sectionsOf(app: App): { group: string; sections: AppSectionDef[] }[] {
  const groups = new Map<string, AppSectionDef[]>();
  for (const section of APP_SECTIONS) {
    if (section.when && !section.when(app)) continue;
    groups.set(section.group, [...(groups.get(section.group) ?? []), section]);
  }
  return [...groups].map(([group, sections]) => ({ group, sections }));
}
