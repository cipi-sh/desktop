/** The same request in the languages people call APIs from. */
import { readCurl, toCurl, toLaravelHttp } from "@/areas/toolbox/lib/curl";
import { toPhp } from "@/areas/toolbox/lib/data";

import type { Ask } from "../backend";

export const LANGUAGES = [
  { id: "curl", label: "cURL", language: "Shell" },
  { id: "laravel", label: "Laravel", language: "PHP" },
  { id: "php", label: "PHP, cURL", language: "PHP" },
  { id: "fetch", label: "JavaScript", language: "JavaScript" },
  { id: "python", label: "Python", language: "Python" },
] as const;
export type SnippetId = (typeof LANGUAGES)[number]["id"];

const quoted = (text: string): string => `'${text.replace(/'/g, "'\\''")}'`;
const php = (text: string): string => `'${text.replace(/\\(?=\\|'|$)/g, "\\\\").replace(/'/g, "\\'")}'`;

export function curl(ask: Ask): string {
  if (!ask.form.length && !ask.file) return toCurl({ url: ask.url, method: ask.method, headers: ask.headers, body: ask.body }) + (ask.insecure ? " \\\n  --insecure" : "");
  const sends = ask.file ? [`--data-binary ${quoted(`@${ask.file}`)}`] : ask.form.map((f) => `-F ${quoted(f.file ? `${f.name}=@${f.file}` : `${f.name}=${f.value}`)}`);
  return [`curl -X ${ask.method} ${quoted(ask.url)}`, ...ask.headers.map(([n, v]) => `-H ${quoted(`${n}: ${v}`)}`), ...sends, ...(ask.insecure ? ["--insecure"] : [])].join(" \\\n  ");
}

export function snippet(id: SnippetId, ask: Ask): string {
  const js = (v: unknown): string => JSON.stringify(v, null, 2);
  switch (id) {
    case "curl": return curl(ask);
    case "laravel": return toLaravelHttp(readCurl(curl(ask)), toPhp as never);
    case "php": {
      const fields = ask.form.length ? `[\n${ask.form.map((f) => `        ${php(f.name)} => ${f.file ? `new CURLFile(${php(f.file)})` : php(f.value)},`).join("\n")}\n    ]` : ask.file ? `file_get_contents(${php(ask.file)})` : ask.body ? php(ask.body) : "";
      return `<?php\n\n$curl = curl_init(${php(ask.url)});\ncurl_setopt_array($curl, [\n    CURLOPT_RETURNTRANSFER => true,\n    CURLOPT_CUSTOMREQUEST => ${php(ask.method)},\n${ask.headers.length ? `    CURLOPT_HTTPHEADER => [\n${ask.headers.map(([n, v]) => `        ${php(`${n}: ${v}`)},`).join("\n")}\n    ],\n` : ""}${fields ? `    CURLOPT_POSTFIELDS => ${fields},\n` : ""}]);\n\n$body = curl_exec($curl);\n$status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);`;
    }
    case "fetch": {
      const form = ask.form.length ? `const form = new FormData();\n${ask.form.map((f) => `form.append(${js(f.name)}, ${f.file ? "file" : js(f.value)});`).join("\n")}\n\n` : "";
      const body = ask.form.length ? "form" : ask.file ? "file" : ask.body ? (jsonOf(ask.body) ?? js(ask.body)) : "";
      const headers = ask.headers.length ? `\n  headers: ${js(Object.fromEntries(ask.headers)).replace(/\n/g, "\n  ")},` : "";
      return `${form}const response = await fetch(${js(ask.url)}, {\n  method: ${js(ask.method)},${headers}${body ? `\n  body: ${body.replace(/\n/g, "\n  ")},` : ""}\n});\n\nconst data = await response.json();`;
    }
    case "python": {
      const parts = [js(ask.method), js(ask.url)];
      if (ask.headers.length) parts.push(`headers=${js(Object.fromEntries(ask.headers))}`);
      if (ask.form.length) {
        const [files, data] = [ask.form.filter((f) => f.file), ask.form.filter((f) => !f.file)];
        if (data.length) parts.push(`data=${js(Object.fromEntries(data.map((f) => [f.name, f.value])))}`);
        if (files.length) parts.push(`files={${files.map((f) => `${js(f.name)}: open(${js(f.file)}, "rb")`).join(", ")}}`);
      } else if (ask.file) parts.push(`data=open(${js(ask.file)}, "rb")`);
      else if (ask.body) parts.push(`data=${js(ask.body)}.encode()`);
      return `import requests\n\nresponse = requests.request(\n    ${parts.map((p) => p.replace(/\n/g, "\n    ")).join(",\n    ")},\n)\n\ndata = response.json()`;
    }
  }
}
function jsonOf(text: string): string | null {
  try {
    return `JSON.stringify(${JSON.stringify(JSON.parse(text), null, 2)})`;
  } catch {
    return null;
  }
}
