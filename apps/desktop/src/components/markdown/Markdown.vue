<script setup lang="ts">
import { computed } from "vue";

import { openInBrowser } from "@/ipc/client";

import { renderMarkdown } from "./render";

/** Text in Markdown. A link to the web opens in the browser; any other is said
 *  with `link`, for who knows what it leads to. */
const props = defineProps<{ text: string }>();
const emit = defineEmits<{ link: [href: string] }>();

const html = computed(() => renderMarkdown(props.text));

function onClick(event: MouseEvent): void {
  const link = (event.target as HTMLElement).closest("a");
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute("href") ?? "";
  if (/^(https?|mailto):/i.test(href)) void openInBrowser(href).catch(() => {});
  else if (href) emit("link", decodeURI(href));
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="markdown select-text text-[13.5px] leading-relaxed" @click="onClick" v-html="html" />
</template>

<style>
.markdown > * + * { margin-top: 0.6em; }
.markdown h1, .markdown h2, .markdown h3, .markdown h4 { font-weight: 600; font-size: 1.05em; margin-top: 1em; }
.markdown h1 { font-size: 1.2em; }
.markdown ul, .markdown ol { padding-left: 1.3em; }
.markdown ul { list-style: square; }
.markdown ol { list-style: decimal; }
.markdown li + li { margin-top: 0.25em; }
.markdown li > ul, .markdown li > ol { margin-top: 0.25em; }
.markdown a { color: hsl(var(--brand)); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.markdown code { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 0.88em; background: hsl(var(--muted)); padding: 0.1em 0.35em; overflow-wrap: anywhere; }
.markdown pre { background: hsl(var(--muted)); padding: 0.7em 0.9em; overflow-x: auto; }
.markdown pre code { background: none; padding: 0; overflow-wrap: normal; }
.markdown blockquote { border-left: 2px solid hsl(var(--input)); padding-left: 0.9em; color: hsl(var(--muted-foreground)); }
.markdown table { display: block; overflow-x: auto; border-collapse: collapse; }
.markdown th, .markdown td { border: 1px solid hsl(var(--border)); padding: 0.3em 0.6em; text-align: left; }
.markdown hr { border-color: hsl(var(--border)); }
</style>
