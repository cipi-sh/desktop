import type { Extension } from "@codemirror/state";

import { baseName } from "./paths";

export type LanguageName =
  | "PHP"
  | "Blade"
  | "JavaScript"
  | "TypeScript"
  | "Vue"
  | "CSS"
  | "HTML"
  | "JSON"
  | "YAML"
  | "Markdown"
  | "XML"
  | "SQL"
  | "Shell"
  | "Environment"
  | "Configuration"
  | "Dockerfile"
  | "Rust"
  | "Go"
  | "Python"
  | "Ruby"
  | "Java"
  | "Twig"
  | "Text";

const BY_ENDING: Record<string, LanguageName> = {
  php: "PHP", phtml: "PHP", inc: "PHP",
  js: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", jsx: "JavaScript",
  ts: "TypeScript", mts: "TypeScript", tsx: "TypeScript",
  vue: "Vue", svelte: "HTML", html: "HTML", htm: "HTML", twig: "Twig",
  rs: "Rust", go: "Go", py: "Python", pyi: "Python", rb: "Ruby", rake: "Ruby", java: "Java",
  css: "CSS", scss: "CSS", less: "CSS", pcss: "CSS",
  json: "JSON", lock: "JSON", webmanifest: "JSON",
  yml: "YAML", yaml: "YAML", neon: "YAML",
  md: "Markdown", markdown: "Markdown",
  xml: "XML", svg: "XML", dist: "XML", plist: "XML",
  sql: "SQL", sh: "Shell", bash: "Shell", zsh: "Shell",
  ini: "Configuration", toml: "Configuration", conf: "Configuration", cnf: "Configuration",
};
const BY_NAME: Record<string, LanguageName> = {
  artisan: "PHP", Dockerfile: "Dockerfile", Caddyfile: "Configuration", ".htaccess": "Configuration",
  Gemfile: "Ruby", Rakefile: "Ruby", ".editorconfig": "Configuration", ".npmrc": "Configuration", ".prettierrc": "JSON", ".babelrc": "JSON",
};

/** The languages Cipi understands: where a name is from, who uses it. */
const READ = new Set<LanguageName>(["PHP", "Blade", "JavaScript", "TypeScript", "Vue", "Rust", "Go", "Python", "Ruby", "Java"]);
export const isRead = (path: string): boolean => READ.has(languageOf(path)) || path.endsWith(".svelte");
/** Whether what a value has is after a dot. */
export const hasDots = (path: string): boolean => !["PHP", "Blade"].includes(languageOf(path));

/** What a file is written in, from its name. */
export function languageOf(path: string): LanguageName {
  const name = baseName(path);
  if (name.startsWith(".env")) return "Environment";
  if (name.endsWith(".blade.php")) return "Blade";
  if (/^phpunit\.xml/.test(name)) return "XML";
  return BY_NAME[name] ?? BY_ENDING[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "Text";
}

/** The support of CodeMirror for a language, loaded when a file needs it. */
export async function support(language: LanguageName, path: string): Promise<Extension> {
  switch (language) {
    case "PHP":
      return (await import("@codemirror/lang-php")).php();
    case "Blade":
    case "HTML":
      return (await import("@codemirror/lang-html")).html();
    case "JavaScript":
    case "TypeScript":
      return (await import("@codemirror/lang-javascript")).javascript({
        typescript: language === "TypeScript",
        jsx: /\.[jt]sx$/.test(path),
      });
    case "Vue":
      return (await import("@codemirror/lang-vue")).vue();
    case "Rust":
      return (await import("@codemirror/lang-rust")).rust();
    case "Go":
      return (await import("@codemirror/lang-go")).go();
    case "Python":
      return (await import("@codemirror/lang-python")).python();
    case "Java":
      return (await import("@codemirror/lang-java")).java();
    case "Twig":
      // The language Twig is a cousin of: the same brackets and words.
      return (await import("@codemirror/lang-jinja")).jinja();
    case "Ruby": {
      const { StreamLanguage } = await import("@codemirror/language");
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/ruby")).ruby);
    }
    case "CSS":
      return (await import("@codemirror/lang-css")).css();
    case "JSON": {
      const [{ json, jsonParseLinter }, { linter }] = await Promise.all([
        import("@codemirror/lang-json"),
        import("@codemirror/lint"),
      ]);
      return [json(), linter(jsonParseLinter())];
    }
    case "YAML":
      return (await import("@codemirror/lang-yaml")).yaml();
    case "Markdown":
      return (await import("@codemirror/lang-markdown")).markdown();
    case "XML":
      return (await import("@codemirror/lang-xml")).xml();
    case "SQL":
      return (await import("@codemirror/lang-sql")).sql();
    case "Shell":
    case "Environment":
    case "Configuration":
    case "Dockerfile": {
      const { StreamLanguage } = await import("@codemirror/language");
      if (language === "Dockerfile") {
        return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/dockerfile")).dockerFile);
      }
      if (language === "Shell") return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/shell")).shell);
      if (path.endsWith(".toml")) return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/toml")).toml);
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/properties")).properties);
    }
    case "Text":
      return [];
  }
}

/** How a file is indented: what most of its lines do. */
export function indentOf(text: string): { tabs: boolean; size: number } {
  let tabs = 0;
  const sizes = new Map<number, number>();
  let before = 0;
  for (const line of text.split("\n", 400)) {
    const space = /^[\t ]*/.exec(line)?.[0] ?? "";
    if (!line.trim()) continue;
    if (space.includes("\t")) tabs += 1;
    else {
      const step = Math.abs(space.length - before);
      if (step >= 2 && step <= 8) sizes.set(step, (sizes.get(step) ?? 0) + 1);
      before = space.length;
    }
  }
  const [best] = [...sizes].sort((a, b) => b[1] - a[1]);
  if (tabs > (best?.[1] ?? 0)) return { tabs: true, size: 4 };
  return { tabs: false, size: best?.[0] ?? 4 };
}
