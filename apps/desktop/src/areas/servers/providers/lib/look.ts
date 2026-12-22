import {
  Archive,
  ArchiveX,
  ArrowRightLeft,
  BellRing,
  Box,
  Boxes,
  Camera,
  ChartColumn,
  Check,
  ChevronRight,
  CircleCheck,
  CircleDollarSign,
  CircleDot,
  CircleX,
  Clock,
  Cloud,
  Code,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileDown,
  FileText,
  Files,
  Fingerprint,
  Flame,
  Globe,
  HeartPulse,
  Info,
  KeyRound,
  LayoutGrid,
  LifeBuoy,
  Lightbulb,
  Link,
  List,
  Lock,
  LockOpen,
  Mail,
  MapPin,
  Maximize2,
  Pause,
  Pencil,
  Play,
  Plus,
  Power,
  RefreshCw,
  Rocket,
  Server,
  Share2,
  Shield,
  ShieldCheck,
  Signal,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquareTerminal,
  Trash2,
  TriangleAlert,
  Undo2,
  Unlink,
  User,
  Wrench,
  X,
  Zap,
} from "lucide-vue-next";
import type { Component } from "vue";

import type { Action, Cell, Column, Section } from "../api";

/** The connectors name the icons of cipi/gui (Heroicons). */
const ICONS: Record<string, Component> = {
  "adjustments-horizontal": SlidersHorizontal,
  apps: LayoutGrid,
  "archive-box": Archive,
  "archive-box-x-mark": ArchiveX,
  "arrow-down-tray": Download,
  "arrow-path": RefreshCw,
  "arrow-uturn-left": Undo2,
  "arrows-pointing-out": Maximize2,
  "arrows-right-left": ArrowRightLeft,
  "bell-alert": BellRing,
  bolt: Zap,
  camera: Camera,
  chart: ChartColumn,
  "chart-bar": ChartColumn,
  check: Check,
  "check-circle": CircleCheck,
  "chevron-right": ChevronRight,
  "circle-stack": Database,
  clock: Clock,
  cloud: Cloud,
  code: Code,
  "code-bracket": Code,
  "command-line": SquareTerminal,
  cube: Box,
  "cube-transparent": Boxes,
  "currency-dollar": CircleDollarSign,
  document: File,
  "document-arrow-down": FileDown,
  "document-duplicate": Files,
  "document-text": FileText,
  external: ExternalLink,
  eye: Eye,
  "eye-off": EyeOff,
  "finger-print": Fingerprint,
  fire: Flame,
  globe: Globe,
  "globe-alt": Globe,
  "globe-europe-africa": Globe,
  heart: HeartPulse,
  info: Info,
  key: KeyRound,
  lifebuoy: LifeBuoy,
  "light-bulb": Lightbulb,
  link: Link,
  "link-slash": Unlink,
  "list-bullet": List,
  "lock-closed": Lock,
  "lock-open": LockOpen,
  mail: Mail,
  "map-pin": MapPin,
  pause: Pause,
  pencil: Pencil,
  play: Play,
  plus: Plus,
  power: Power,
  rocket: Rocket,
  "rocket-launch": Rocket,
  server: Server,
  "server-stack": Server,
  share: Share2,
  shield: Shield,
  "shield-check": ShieldCheck,
  signal: Signal,
  sparkles: Sparkles,
  "squares-2x2": LayoutGrid,
  stop: Square,
  trash: Trash2,
  user: User,
  warning: TriangleAlert,
  wrench: Wrench,
  x: X,
  "x-circle": CircleX,
};

export const iconOf = (name: string): Component => ICONS[name] ?? CircleDot;

/** The groups of the catalogue, in the order of cipi/gui. */
export const CATEGORIES: readonly { key: string; label: string }[] = [
  { key: "cloud", label: "Clouds and servers" },
  { key: "dns", label: "Domains and DNS" },
  { key: "storage", label: "Object storage" },
  { key: "email", label: "Email" },
  { key: "monitoring", label: "Monitoring" },
  { key: "security", label: "Security" },
];

const TONES: Record<string, string> = {
  green: "bg-live",
  red: "bg-destructive",
  yellow: "bg-warning",
  amber: "bg-warning",
  orange: "bg-warning",
  blue: "bg-foreground/60",
  sky: "bg-foreground/60",
};

/** The square of a status cell. */
export function toneOf(column: Column, cell: Cell): string {
  if (column.format === "bool") return cell.text === "yes" ? "bg-live" : "bg-faint/50";
  return TONES[cell.color] ?? "bg-faint/50";
}

/** What names a row: its first cell that says something. */
export const nameOfRow = (section: Section, cells: Record<string, Cell>): string =>
  section.columns.map((c) => cells[c.name]?.text ?? "").find((text) => text !== "") ?? "";

/** What the provider keeps in such a section holds data of its own. */
const HOLDS_DATA = new Set(["server", "server-stack", "circle-stack", "archive-box", "globe", "globe-alt", "globe-europe-africa"]);

/**
 * Whether to have the name typed before a deletion. The connectors only say
 * that an action is dangerous, so this goes by what they say of the section: a
 * zone, a bucket, a server or a database takes what is in it along.
 */
export function isIrreversible(section: Section, action: Action): boolean {
  if (!action.danger || section.parent !== null || !/delete|destroy|terminate|remove/i.test(action.key)) return false;
  return HOLDS_DATA.has(section.icon) || section.actions.some((a) => a.opens !== null);
}

/** The columns that fit `width` px beside the actions, the first always. */
export function columnsThatFit(columns: readonly Column[], width: number, actionsWidth: number): number {
  if (width === 0) return columns.length;
  const room = width - actionsWidth - 210;
  return Math.max(1, Math.min(columns.length, 1 + Math.floor(room / 128)));
}
