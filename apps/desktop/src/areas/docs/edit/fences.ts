import type { LanguageSupport } from "@codemirror/language";

import { languageOf, support } from "@/areas/site/code/languages";

const NAMES: Record<string, string> = { shell: "sh", console: "sh", javascript: "js", typescript: "ts", env: "ini", dotenv: "ini", dockerfile: "Dockerfile", markdown: "md" };

/** The language of a block of code, by the name written beside it. */
export async function languageIn(info: string, code = ""): Promise<LanguageSupport | null> {
  const name = info.trim().split(/[\s,{:]/)[0]!.toLowerCase();
  if (!name) return null;
  // PHP is rarely opened in an example.
  if (name === "php" && !code.includes("<?")) return (await import("@codemirror/lang-php")).php({ plain: true });
  const path = NAMES[name] === "Dockerfile" ? "Dockerfile" : name === "blade" ? "x.blade.php" : `x.${NAMES[name] ?? name}`;
  const found = await support(languageOf(path), path).catch(() => []);
  const one = (Array.isArray(found) ? found : [found]).find((e) => e && typeof e === "object" && ("language" in e || "parser" in e));
  if (!one) return null;
  const { LanguageSupport: Whole, Language } = await import("@codemirror/language");
  return one instanceof Language ? new Whole(one) : (one as unknown as LanguageSupport);
}
