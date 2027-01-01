import {
  Braces,
  ArrowLeftRight,
  CodeXml,
  Database,
  Gauge,
  Globe,
  Hexagon,
  Inbox,
  KeyRound,
  Laptop,
  LayoutDashboard,
  Package,
  GitBranch,
  PocketKnife,
  Server,
  Settings,
  Share2,
  Image as ImageIcon,
  ShieldCheck,
  SquareTerminal,
  Stethoscope,
  Wifi,
  Wrench,
} from "lucide-vue-next";
import type { Component } from "vue";

/** The icon of each page, by its path: the sidebar and the palette show the same. */
export const PAGE_ICONS: Readonly<Record<string, Component>> = {
  "/overview": LayoutDashboard,
  "/sites": Globe,
  "/proxies": ArrowLeftRight,
  "/integrations": Share2,
  "/lan": Wifi,
  "/php": CodeXml,
  "/node": Hexagon,
  "/services": Database,
  "/tooling": Wrench,
  "/suite": Package,
  "/mail": Inbox,
  "/insights": Gauge,
  "/doctor": Stethoscope,
  "/general": Settings,
};

/** The icon of each area of the rail, by its id. */
export const AREA_ICONS: Readonly<Record<string, Component>> = {
  local: Laptop,
  servers: Server,
  ssh: SquareTerminal,
  databases: Database,
  api: Braces,
  images: ImageIcon,
  security: ShieldCheck,
  vault: KeyRound,
  git: GitBranch,
  toolbox: PocketKnife,
};
