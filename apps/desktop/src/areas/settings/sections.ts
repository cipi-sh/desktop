import { Bot, CirclePower, Cpu, CodeXml, Folders, Puzzle, Info, Network, Plug, SlidersHorizontal, Waypoints } from "lucide-vue-next";
import type { Component } from "vue";

import { t } from "@/i18n";
import type { Command } from "@/lib/shortcuts/registry";

export type SectionId = "app" | "startup" | "code" | "browsers" | "assistants" | "local-models" | "mcp" | "network" | "proxy" | "sites" | "about";

export interface Section {
  id: SectionId;
  label: string;
  icon: Component;
  group: "Cipi" | "Assistants" | "Local environment" | "";
  /** It is the local environment that holds it: without it there is nothing to set. */
  local?: boolean;
}

/** The pages of Settings, as the sidebar lists them. */
export const SECTIONS: readonly Section[] = [
  { id: "app", label: "Appearance and tools", icon: SlidersHorizontal, group: "Cipi" },
  { id: "startup", label: "Startup", icon: CirclePower, group: "Cipi" },
  { id: "code", label: "Code editor", icon: CodeXml, group: "Cipi" },
  { id: "browsers", label: "Passwords in browsers", icon: Puzzle, group: "Cipi" },
  { id: "assistants", label: "Accounts", icon: Bot, group: "Assistants" },
  { id: "local-models", label: "Local models", icon: Cpu, group: "Assistants" },
  { id: "mcp", label: "MCP servers", icon: Plug, group: "Assistants" },
  { id: "network", label: "Domains and ports", icon: Network, group: "Local environment", local: true },
  { id: "sites", label: "Every site", icon: Folders, group: "Local environment", local: true },
  { id: "proxy", label: "Network proxy", icon: Waypoints, group: "Local environment", local: true },
  { id: "about", label: "About and updates", icon: Info, group: "" },
];

export const sectionOf = (id: unknown): Section | undefined => SECTIONS.find((s) => s.id === id);
export const pathOf = (id: SectionId): string => `/general/${id}`;

export interface Setting {
  /** The `data-setting` of its row. */
  id: string;
  section: SectionId;
  label: string;
  /** Other words one could look for it with. */
  words: string;
}

/** Every setting, for who types its name instead of looking for it. */
export const settings = (): Setting[] => [
  { id: "theme", section: "app", label: t("settings.general.theme.label"), words: "dark light appearance colors" },
  { id: "tray", section: "app", label: t("settings.general.tray.label"), words: "menu bar icon" },
  { id: "title-bar", section: "app", label: t("settings.general.titleBar.label"), words: "window buttons close minimize" },
  { id: "editor", section: "app", label: t("settings.general.editor.label"), words: "ide vscode phpstorm cursor sublime zed" },
  { id: "cli", section: "app", label: t("settings.general.cli.label"), words: "command path shell php composer" },
  { id: "app-login", section: "startup", label: t("settings.general.startup.gui"), words: "autostart boot" },
  { id: "minimized", section: "startup", label: t("settings.general.startup.minimized"), words: "hidden tray autostart" },
  { id: "daemon-login", section: "startup", label: t("settings.general.startup.daemon"), words: "autostart boot background service" },
  { id: "daemon-with-app", section: "startup", label: t("settings.general.startup.daemonWithApp"), words: "autostart" },
  { id: "daemon-stop", section: "startup", label: t("settings.general.startup.daemonStopOnQuit"), words: "exit close" },
  { id: "format-on-save", section: "code", label: "Lay out the code when a file is saved", words: "format formatter autoformat gofmt goimports pint prettier rustfmt php cs fixer biome ruff black style indent tabs" },
  { id: "wrap-lines", section: "code", label: "Wrap long lines", words: "word wrap editor" },
  { id: "editor-keys", section: "code", label: "Keyboard shortcuts of the editor", words: "keys keymap commands" },
  { id: "browser-passwords", section: "browsers", label: "Fill in and keep passwords in the browser", words: "extension chrome chromium edge brave arc opera vivaldi firefox autofill password manager" },
  { id: "accounts", section: "assistants", label: "Claude Code, Codex and Cursor", words: "ai assistant account subscription api key sign in login anthropic openai" },
  { id: "local-models", section: "local-models", label: "Coding models on this computer", words: "local ai llm ollama offline private free qwen gpt-oss gemma download gpu memory" },
  { id: "servers", section: "mcp", label: "MCP servers", words: "ai agent tools context protocol sentry boost playwright custom" },
  { id: "cipi-server", section: "mcp", label: "Cipi for other agents", words: "mcp claude desktop connect an agent" },
  { id: "tld", section: "network", label: "Ending of the local domains", words: "tld .test domain" },
  { id: "ports", section: "network", label: t("settings.general.ports.group"), words: "http https dns mail smtp dumps 80 443" },
  { id: "symlinks", section: "sites", label: t("settings.general.symlink.label"), words: "security links" },
  { id: "processes", section: "sites", label: "Processes of the sites", words: "idle timeout queue vite wake on demand logs defaults" },
  { id: "proxy", section: "proxy", label: "Network proxy", words: "internet outbound company vpn certificate" },
  { id: "updates", section: "about", label: "Updates", words: "version channel stable edge upgrade" },
  { id: "logs", section: "about", label: "Logs and diagnostics", words: "troubleshooting report bug support" },
];

/** The settings with every word of `query`, by label first. */
export function findSettings(query: string): Setting[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const inLabel = (s: Setting): boolean => words.every((w) => s.label.toLowerCase().includes(w));
  return settings()
    .filter((s) => words.every((w) => `${s.label} ${s.words} ${sectionOf(s.section)?.label}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(inLabel(b)) - Number(inLabel(a)));
}

export const settingRoute = (s: Setting): { path: string; query: { at: string } } => ({ path: pathOf(s.section), query: { at: s.id } });

/** For the palette: each setting, once something is typed. */
export const settingCommands = (): Command[] =>
  settings().map((s) => ({
    id: `setting:${s.id}`,
    title: s.label,
    detail: sectionOf(s.section)?.label,
    keywords: `settings ${s.words}`,
    group: "Settings",
    icon: sectionOf(s.section)?.icon,
    scopes: ["main"],
    inPalette: true,
    onSearch: true,
    run: (ctx) => ctx.push(`${pathOf(s.section)}?at=${s.id}`),
  }));
