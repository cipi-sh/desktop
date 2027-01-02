/**
 * How the code is laid out: with which tool, when, and what is asked of it
 * where the project does not say. Who does it is `src-tauri/src/areas/site_format.rs`.
 */
import { languageOf, type LanguageName } from "./languages";
import { kept } from "./settings";

/** What is chosen for a language. What is missing is left to the tool. */
export interface Formatting {
  /** When the file is saved. */
  save: boolean;
  /** The id of a tool. Empty for the first one found. */
  tool: string;
  size: number | null;
  tabs: boolean | null;
  width: number | null;
  singleQuotes: boolean | null;
  semicolons: boolean | null;
  preset: string;
}

export interface FormatGroup {
  id: string;
  title: string;
  /** The words of the engine for its languages. */
  of: string[];
  names: LanguageName[];
}
export const FORMAT_GROUPS: FormatGroup[] = [
  { id: "go", title: "Go", of: ["go"], names: ["Go"] },
  { id: "php", title: "PHP", of: ["php"], names: ["PHP"] },
  { id: "blade", title: "Blade", of: ["blade"], names: ["Blade"] },
  { id: "twig", title: "Twig", of: ["twig"], names: ["Twig"] },
  { id: "script", title: "JavaScript, TypeScript and Vue", of: ["javascript", "typescript", "vue"], names: ["JavaScript", "TypeScript", "Vue"] },
  { id: "page", title: "HTML and CSS", of: ["html", "css"], names: ["HTML", "CSS"] },
  { id: "data", title: "JSON, YAML and Markdown", of: ["json", "yaml", "markdown"], names: ["JSON", "YAML", "Markdown"] },
  { id: "rust", title: "Rust", of: ["rust"], names: ["Rust"] },
  { id: "python", title: "Python", of: ["python"], names: ["Python"] },
  { id: "ruby", title: "Ruby", of: ["ruby"], names: ["Ruby"] },
  { id: "java", title: "Java", of: ["java"], names: ["Java"] },
  { id: "shell", title: "Shell", of: ["shell"], names: ["Shell"] },
];

const USUAL: Formatting = { save: false, tool: "", size: null, tabs: null, width: null, singleQuotes: null, semicolons: null, preset: "" };

/** Before there was one choice for every language. */
function before(): boolean {
  try {
    return localStorage.getItem("cipi.code.format") === "true";
  } catch {
    return false;
  }
}
/** Go has one way to be laid out, which its own tool knows and everybody
 *  follows. The others are the project's business, until somebody says so. */
const first = (): Record<string, Partial<Formatting>> => (before() ? Object.fromEntries(FORMAT_GROUPS.map((g) => [g.id, { save: true }])) : { go: { save: true } });

/** Whether anything is laid out when it is saved. */
export const formatOnSave = kept("cipi.code.formatOnSave", true);
export const formatting = kept<Record<string, Partial<Formatting>>>("cipi.code.formatting", first());
/** The sites whose files are saved as they are. */
export const leftAlone = kept<string[]>("cipi.code.formatNotIn", []);

export const groupOf = (path: string): FormatGroup | undefined => {
  const name = path.endsWith(".svelte") ? "Vue" : languageOf(path);
  return FORMAT_GROUPS.find((g) => g.names.includes(name));
};
export const chosen = (id: string): Formatting => ({ ...USUAL, ...formatting.value[id] });
export function choose(id: string, change: Partial<Formatting>): void {
  formatting.value = { ...formatting.value, [id]: { ...formatting.value[id], ...change } };
}

/** Whether saving this file lays it out. */
export function isFormattedOnSave(path: string, site: string): boolean {
  const group = groupOf(path);
  return !!group && formatOnSave.value && !leftAlone.value.includes(site) && chosen(group.id).save;
}
/** Turns it on or off for the language of a file, and whatever else kept it off. */
export function setOnSave(path: string, site: string, on: boolean): void {
  const group = groupOf(path);
  if (!group) return;
  choose(group.id, { save: on });
  if (!on) return;
  if (!formatOnSave.value) {
    // The others stay as they were: off.
    for (const g of FORMAT_GROUPS) if (g.id !== group.id && chosen(g.id).save) choose(g.id, { save: false });
    formatOnSave.value = true;
  }
  leftAlone.value = leftAlone.value.filter((s) => s !== site);
}
/** What a tool is asked for a file. */
export const howFor = (path: string): Omit<Formatting, "save"> => {
  const { save: _, ...how } = chosen(groupOf(path)?.id ?? "");
  return how;
};

export type Option = "size" | "tabs" | "width" | "singleQuotes" | "semicolons" | "preset";
/** What can be asked of each tool. */
export const OPTIONS: Record<string, Option[]> = {
  prettier: ["tabs", "size", "width", "singleQuotes", "semicolons"],
  biome: ["tabs", "size", "width"],
  rustfmt: ["tabs", "size", "width"],
  ruff: ["width"],
  black: ["width"],
  shfmt: ["tabs", "size"],
  pint: ["preset"],
  "php-cs-fixer": ["preset"],
  phpcbf: ["preset"],
};
export const PRESETS: Record<string, { value: string; label: string }[]> = {
  pint: [{ value: "laravel", label: "Laravel" }, { value: "per", label: "PER" }, { value: "psr12", label: "PSR-12" }, { value: "symfony", label: "Symfony" }],
  "php-cs-fixer": [{ value: "@Symfony", label: "Symfony" }, { value: "@PER-CS", label: "PER" }, { value: "@PSR12", label: "PSR-12" }],
  phpcbf: [{ value: "PSR12", label: "PSR-12" }, { value: "WordPress", label: "WordPress" }, { value: "Drupal", label: "Drupal" }],
};
