<script setup lang="ts">
import { highlightCode } from "@lezer/highlight";
import { StyleModule } from "style-mod";
import { computed, nextTick, ref, watch } from "vue";

import { codeHighlight } from "@/lib/codeTheme";

import { languageIn } from "../edit/fences";
import { resolve } from "../lib/links";
import { renderPage } from "../lib/render";
import { usePictures } from "../usePictures";

/** A page to read. `page` is its path from `.docs`, where its links start. */
const props = defineProps<{ site: string; page: string; text: string; anchor?: string; lost?: readonly string[] }>();
const emit = defineEmits<{ link: [href: string] }>();

const html = computed(() => renderPage(props.text));
const box = ref<HTMLElement | null>(null);
const pictures = usePictures(() => props.site);

function picture(into: HTMLElement, url: string, label: string): void {
  into.replaceChildren(Object.assign(document.createElement("img"), { src: url, alt: label, title: label }));
}
async function paint(code: HTMLElement): Promise<void> {
  const text = code.textContent ?? "";
  const found = await languageIn(code.dataset.lang ?? "", text).catch(() => null);
  if (!found || !codeHighlight.module) return;
  StyleModule.mount(document, codeHighlight.module);
  const out: (Node | string)[] = [];
  highlightCode(text, found.language.parser.parse(text), codeHighlight, (part, classes) => out.push(classes ? Object.assign(document.createElement("span"), { textContent: part, className: classes }) : part), () => out.push("\n"));
  code.replaceChildren(...out);
}
async function dress(): Promise<void> {
  await nextTick();
  const root = box.value;
  if (!root) return;
  for (const at of root.querySelectorAll<HTMLElement>(".doc-picture")) {
    const [href, label] = [at.dataset.at ?? "", at.textContent ?? ""];
    void pictures.of(props.page, href).then((url) => {
      if (url) return picture(at, url, label);
      const web = /^https?:/i.test(href);
      at.replaceChildren(Object.assign(document.createElement("a"), { href, textContent: web ? `Picture on ${new URL(href).host}${label ? `: ${label}` : ""}` : `Picture not found: ${label || href}` }));
    });
  }
  for (const at of root.querySelectorAll<HTMLElement>(".doc-drawing")) {
    const code = decodeURIComponent(at.dataset.code ?? "");
    void pictures.drawn(code).then((url) => {
      if (url) return picture(at, url, "Drawing");
      at.replaceChildren(Object.assign(document.createElement("pre"), { textContent: code }));
    });
  }
  for (const code of root.querySelectorAll<HTMLElement>("code[data-lang]:not([data-lang=''])")) void paint(code);
  for (const a of root.querySelectorAll<HTMLAnchorElement>("a")) {
    const href = a.getAttribute("href") ?? "";
    const to = resolve(props.page, href);
    if (props.lost?.includes(href)) a.classList.add("doc-gone");
    a.title = props.lost?.includes(href) ? `There is no page at ${href}` : to && "code" in to ? to.code : to && "web" in to ? href : "";
  }
  go();
}
watch(html, dress, { immediate: true });
function go(): void {
  if (props.anchor) box.value?.querySelector(`#${CSS.escape(`doc-${props.anchor}`)}`)?.scrollIntoView({ block: "start" });
}
watch(() => props.anchor, go);

function onClick(event: MouseEvent): void {
  const link = (event.target as HTMLElement).closest("a");
  if (!link) return;
  event.preventDefault();
  emit("link", link.getAttribute("href") ?? "");
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div ref="box" class="doc-text select-text" @click="onClick" v-html="html" />
</template>

<style>
.doc-text { font-size: 15px; line-height: 1.7; }
.doc-text > * + * { margin-top: 0.85em; }
.doc-text h1, .doc-text h2, .doc-text h3, .doc-text h4 { font-weight: 700; line-height: 1.3; scroll-margin-top: 20px; }
.doc-text h1 { font-size: 28px; letter-spacing: -0.01em; }
.doc-text h2 { font-size: 20px; margin-top: 1.9em; }
.doc-text h3 { font-size: 16.5px; margin-top: 1.5em; }
.doc-text ul, .doc-text ol { padding-left: 1.35em; }
.doc-text ul { list-style: square; }
.doc-text ul ::marker { color: hsl(var(--faint)); }
.doc-text ol { list-style: decimal; }
.doc-text li + li { margin-top: 0.3em; }
.doc-text li > ul, .doc-text li > ol { margin-top: 0.3em; }
.doc-text li:has(> input), .doc-text li:has(> p > input) { list-style: none; margin-left: -1.35em; }
.doc-text li input { accent-color: hsl(var(--brand)); width: 15px; height: 15px; vertical-align: -2px; margin-right: 6px; }
.doc-text a { color: hsl(var(--brand)); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.doc-text a.doc-gone { color: hsl(var(--destructive)); text-decoration-style: dashed; }
.doc-text code { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 0.85em; background: hsl(var(--muted)); padding: 0.12em 0.35em; overflow-wrap: anywhere; }
.doc-text pre { background: hsl(var(--muted)); padding: 0.85em 1em; overflow-x: auto; font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 12.5px; line-height: 1.65; }
.doc-text pre code { background: none; padding: 0; font-size: inherit; overflow-wrap: normal; }
.doc-text blockquote { border-left: 3px solid hsl(var(--input)); padding-left: 1em; color: hsl(var(--muted-foreground)); }
.doc-text .doc-note { border-left: 3px solid hsl(var(--live)); background: hsl(var(--selected)); padding: 0.7em 1em; }
.doc-text .doc-note[data-tone="warning"] { border-left-color: hsl(var(--warning)); background: hsl(var(--warning) / 0.1); }
.doc-text .doc-note > p + p { margin-top: 0.4em; }
.doc-text .doc-note-name { font-weight: 700; font-size: 12.5px; }
.doc-text table { display: block; overflow-x: auto; border-collapse: collapse; font-size: 14px; }
.doc-text th, .doc-text td { border: 1px solid hsl(var(--border)); padding: 0.4em 0.75em; text-align: left; vertical-align: top; }
.doc-text th { background: hsl(var(--muted) / 0.6); font-weight: 600; }
.doc-text hr { border-color: hsl(var(--border)); }
.doc-text img { max-width: 100%; border: 1px solid hsl(var(--border)); }
.doc-text .doc-drawing img { display: block; margin: 0 auto; max-height: 560px; }
</style>
