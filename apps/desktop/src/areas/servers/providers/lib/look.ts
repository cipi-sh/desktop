import {
  Activity,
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
  GitBranch,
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

import type { Tone } from "../../ui/Status.vue";
import type { Account, Action, Cell, Column, Connector, Row, Section } from "../api";

/** The connectors name the icons of cipi/gui (Heroicons). */
const ICONS: Record<string, Component> = {
  activity: Activity,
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
  branch: GitBranch,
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
  list: List,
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
  { key: "code", label: "Code" },
];

const TONES: Record<string, Tone> = { green: "ok", red: "bad", yellow: "warn", amber: "warn", orange: "warn" };

/** The square of a status cell. */
export function toneOf(column: Column, cell: Cell | undefined): Tone {
  if (!cell) return "idle";
  if (column.format === "bool") return cell.text === "yes" ? "ok" : "idle";
  return TONES[cell.color] ?? "idle";
}

/** How an account is, and what its provider said: "ok" and who it is, or why
 *  it was refused. */
export function accountState(account: Account): { tone: Tone; word: string; detail: string } {
  const detail = account.status.replace(/^ok\b[ ·]*/, "");
  if (account.healthy) return { tone: "ok", word: "Connected", detail };
  return account.status ? { tone: "bad", word: "Refused", detail } : { tone: "idle", word: "Not checked", detail };
}

/** Whether what was typed finds a connector. */
export function finds(connector: Connector, typed: string): boolean {
  const text = [connector.label, connector.key, connector.description, ...Object.values(connector.also_in)].join(" ").toLowerCase();
  return typed.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** Whether it is in a group, by itself or for a part of it. */
export const isIn = (connector: Connector, category: string): boolean =>
  connector.category === category || category in connector.also_in;

const said = (row: Row, column: Column): string => row.cells[column.name]?.text ?? "";
/** A word for a state or a kind names nothing. */
const names = (column: Column): boolean => column.format === "text" || column.format === "mono";

/** What names a row: its first cell that says something of its own. A DNS
 *  record says its type too, as a name has several. */
export function nameOfRow(section: Section, row: Row): string {
  const name = section.columns.filter(names).map((c) => said(row, c)).find((text) => text !== "") ?? "";
  const [first] = section.columns;
  const kind = first?.format === "badge" && /type$/i.test(first.name) ? said(row, first) : "";
  return [kind, name].filter(Boolean).join(" ") || row.id;
}

/** Its name, and what sets it apart when another row has the same: two mail
 *  servers of one domain. */
export function nameAmong(section: Section, row: Row, rows: readonly Row[]): string {
  const name = nameOfRow(section, row);
  const same = rows.filter((r) => r.id !== row.id && nameOfRow(section, r) === name);
  if (!same.length) return name;
  const apart = section.columns.find((c) => names(c) && said(row, c) !== "" && same.every((r) => said(r, c) !== said(row, c)));
  return apart ? `${name} (${said(row, apart)})` : name;
}

/** The badges of a list that are only words, as the type of a DNS record: with
 *  no colour among them there is no state to show. */
export const plainBadges = (section: Section, rows: readonly Row[]): ReadonlySet<string> =>
  new Set(
    section.columns
      .filter((c) => c.format === "badge" && rows.every((r) => toneOf(c, r.cells[c.name]) === "idle"))
      .map((c) => c.name),
  );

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

/** How many columns fit `width` px beside the actions, the first always. The
 *  rest is in the details of a row. */
export function columnsThatFit(columns: readonly Column[], width: number, actionsWidth: number): number {
  if (width === 0) return columns.length;
  const room = width - actionsWidth - 210;
  return Math.max(1, Math.min(columns.length, 1 + Math.floor(room / 124)));
}
