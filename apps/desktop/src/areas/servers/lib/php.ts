/** `GET /php` and `GET /php/ini`, and what may be typed in a setting of PHP. */
import { newer } from "./status";

export interface PhpList {
  default: string | null;
  installable?: string[];
  versions: { version: string; status: string; apps: number; default?: boolean }[];
}

export interface IniSetting {
  key: string;
  type: "size" | "int" | "flag" | "tz" | "jit" | string;
  description: string;
  value: string | null;
  /** Who set it: `app`, `limit` (the app's limits), `server`, `cipi`, `default`, `unset`. */
  source: string;
  server_value?: string | null;
  /** Set here, so it can be taken back. */
  set: boolean;
}

export interface Ini {
  php: string;
  versions?: string[];
  fpm?: boolean;
  settings: IniSetting[];
}

/** Installed, and older than everything Cipi installs today: its apps keep
 *  running and no other app can be put on it. */
export function legacyVersions(php: PhpList): string[] {
  const offered = [...(php.installable ?? [])].sort(newer);
  const oldest = offered[0];
  if (!oldest) return [];
  return php.versions.map((v) => v.version).filter((v) => !offered.includes(v) && newer(v, oldest) < 0);
}

/** Installed versions an app can be created on or moved to. */
export const assignableVersions = (php: PhpList): string[] => {
  const legacy = legacyVersions(php);
  return php.versions.map((v) => v.version).filter((v) => !legacy.includes(v));
};

export const missingVersions = (php: PhpList): string[] => {
  const installed = new Set(php.versions.map((v) => v.version));
  return [...(php.installable ?? [])].filter((v) => !installed.has(v)).sort((a, b) => newer(b, a));
};

/** The ones people come to change, in this order; the rest is behind a filter. */
const COMMON = ["upload_max_filesize", "post_max_size", "memory_limit", "max_execution_time", "max_input_time", "max_input_vars", "max_file_uploads", "date.timezone"];

export function groupSettings(settings: readonly IniSetting[]): { title: string; settings: IniSetting[] }[] {
  const common = COMMON.flatMap((key) => settings.find((s) => s.key === key) ?? []);
  const rest = settings.filter((s) => !COMMON.includes(s.key));
  return [
    { title: "Limits and time", settings: common },
    { title: "Errors, sessions and output", settings: rest.filter((s) => !s.key.startsWith("opcache.")) },
    { title: "OPcache", settings: rest.filter((s) => s.key.startsWith("opcache.")) },
  ].filter((g) => g.settings.length);
}

const RULES: Record<string, [RegExp, string]> = {
  size: [/^(-1|\d+[KMG]?)$/i, "A size such as 512K, 64M or 2G, or -1 for no limit"],
  int: [/^-?\d+$/, "A whole number"],
  flag: [/^(on|off|1|0|true|false|yes|no)$/i, "On or Off"],
  tz: [/^[A-Za-z]+(\/[A-Za-z0-9_+-]+)*$/, "A time zone such as Europe/Rome or UTC"],
  jit: [/^(off|on|disable|tracing|function|\d{4})$/i, "off, tracing, function, or four digits"],
};

/** Why a value cannot be set, or null. */
export function iniProblem(setting: Pick<IniSetting, "type">, value: string): string | null {
  const [pattern, wants] = RULES[setting.type] ?? [/^[A-Za-z0-9_+./:-]{1,64}$/, "One word"];
  return pattern.test(value) && value.length <= 64 ? null : wants;
}
