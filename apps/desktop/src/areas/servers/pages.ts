import { Activity, ArrowLeftRight, BadgeCheck, Bell, Boxes, BrickWall, Braces, Cloud, Cog, Container, Database, DatabaseBackup, DatabaseZap, Gauge, Hexagon, Globe, KeyRound, LayoutGrid, Mail, Newspaper, PackageCheck, Route, ScrollText, ShieldCheck, Split } from "lucide-vue-next";
import type { Component } from "vue";
import type { RouteRecordRaw } from "vue-router";

/**
 * The pages of a server, once: the sidebar, the routes and the palette are all
 * made from this list, in this order. `path` is under `/servers/:server`; the
 * overview has none.
 */
export interface ServerPageDef {
  path: string;
  label: string;
  icon: Component;
  group: string;
  /** Other words one would look for it with. */
  keywords?: string;
  view: () => Promise<unknown>;
  /** Pages below this one that keep it lit in the sidebar. */
  below?: RouteRecordRaw[];
}

export const SERVER_PAGES: readonly ServerPageDef[] = [
  { path: "", label: "Overview", icon: Gauge, group: "", keywords: "status health home", view: () => import("./views/server/OverviewView.vue") },
  {
    path: "apps",
    label: "Apps",
    icon: LayoutGrid,
    group: "",
    keywords: "sites deploy laravel node",
    view: () => import("./views/apps/AppsView.vue"),
    below: [{ path: "apps/:app/:section?", name: "server-app", component: () => import("./views/apps/AppView.vue"), props: true }],
  },
  {
    path: "databases",
    label: "Databases",
    icon: Database,
    group: "",
    keywords: "mysql mariadb postgresql sql dump restore",
    view: () => import("./views/databases/DatabasesView.vue"),
  },
  { path: "monitoring", label: "Monitoring", icon: Activity, group: "Health", keywords: "metrics cpu memory load network disk space checks uptime heartbeat retention", view: () => import("./views/health/MonitoringView.vue") },
  { path: "notifications", label: "Notifications", icon: Bell, group: "Health", keywords: "alerts slack email smtp telegram discord ntfy webhook events", view: () => import("./views/health/NotificationsView.vue") },
  { path: "traffic", label: "Traffic", icon: Route, group: "Web", keywords: "requests analytics visitors countries geoip optimizer redirects njs slow", view: () => import("./views/web/TrafficView.vue") },
  { path: "domain", label: "Domain", icon: Globe, group: "Web", keywords: "wildcard dns webhooks previews", view: () => import("./views/web/DomainView.vue") },
  {
    path: "balancers",
    label: "Balancers",
    icon: Split,
    group: "Web",
    keywords: "load balancer haproxy backends canary upstream",
    view: () => import("./views/web/BalancersView.vue"),
    below: [{ path: "balancers/:balancer", name: "server-balancer", component: () => import("./views/web/BalancerView.vue"), props: true }],
  },
  { path: "wordpress", label: "WordPress", icon: Newspaper, group: "Web", keywords: "wp core plugins updates", view: () => import("./views/web/WordpressView.vue") },
  { path: "php", label: "PHP", icon: Braces, group: "Stack", keywords: "fpm version php.ini memory_limit upload opcache", view: () => import("./views/stack/PhpView.vue") },
  { path: "runtimes", label: "Node, Rust and Go", icon: Hexagon, group: "Stack", keywords: "node npm cargo toolchain runtime", view: () => import("./views/stack/RuntimesView.vue") },
  { path: "engines", label: "Database engines", icon: DatabaseZap, group: "Stack", keywords: "mariadb mysql postgresql install slow queries point in time recovery", view: () => import("./views/stack/EnginesView.vue") },
  { path: "services", label: "Services", icon: Cog, group: "Stack", keywords: "nginx restart valkey redis meilisearch search packages swap logs syslog", view: () => import("./views/stack/ServicesView.vue") },
  { path: "docker", label: "Docker", icon: Container, group: "Stack", keywords: "containers compose images registry mailpit gotenberg rabbitmq", view: () => import("./views/stack/DockerView.vue") },
  { path: "mailer", label: "Mailer", icon: Mail, group: "Stack", keywords: "smtp email postfix dkim spf dmarc relay queue", view: () => import("./views/stack/MailerView.vue") },
  {
    path: "storage",
    label: "Storage",
    icon: Boxes,
    group: "Stack",
    keywords: "s3 buckets objects garage uploads keys",
    view: () => import("./views/stack/StorageView.vue"),
    below: [{ path: "storage/:bucket", name: "server-bucket", component: () => import("./views/stack/BucketView.vue"), props: true }],
  },
  { path: "firewall", label: "Firewall", icon: BrickWall, group: "Security", keywords: "ports ufw block ban fail2ban crowdsec cloudflare real ip http2 http3", view: () => import("./views/security/FirewallView.vue") },
  { path: "protection", label: "Protection", icon: ShieldCheck, group: "Security", keywords: "shield waf scanner vulnerabilities wpscan encryption luks", view: () => import("./views/security/ProtectionView.vue") },
  { path: "certificates", label: "Certificates", icon: BadgeCheck, group: "Security", keywords: "ssl tls https acme lets encrypt ca trust wildcard dns", view: () => import("./views/security/CertificatesView.vue") },
  { path: "access", label: "Access", icon: KeyRound, group: "Security", keywords: "ssh keys port whitelist ip api zero trust tailscale netbird cloudflare tunnel", view: () => import("./views/security/AccessView.vue") },
  { path: "audit", label: "Audit trail", icon: ScrollText, group: "Security", keywords: "history who log compliance", view: () => import("./views/security/AuditView.vue") },
  { path: "backups", label: "Backups", icon: DatabaseBackup, group: "Operations", keywords: "restore snapshot s3 sftp bucket storage box retention encryption key", view: () => import("./views/operations/BackupsView.vue") },
  { path: "transfer", label: "Transfer", icon: ArrowLeftRight, group: "Operations", keywords: "sync move migrate copy apps another server", view: () => import("./views/operations/TransferView.vue") },
  { path: "updates", label: "Updates", icon: PackageCheck, group: "Operations", keywords: "upgrade cipi release signed delay self-update", view: () => import("./views/operations/UpdatesView.vue") },
  { path: "cloud", label: "Cloud", icon: Cloud, group: "Operations", keywords: "aws amazon ec2 ses s3 rds elasticache sqs lambda serverless iam policy", view: () => import("./views/operations/CloudView.vue") },
];

/** `overview`, `apps`…: the route is `server-<name>`. */
export const pageName = (page: ServerPageDef): string => `server-${page.path === "" ? "overview" : page.path}`;
export const pagePath = (server: string, page: Pick<ServerPageDef, "path">): string => `/servers/${server}${page.path ? `/${page.path}` : ""}`;
