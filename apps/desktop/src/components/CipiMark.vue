<script setup lang="ts">
/**
 * Cipi's mark (cipi.sh/docs/brand): four square cells, the live one lime with
 * a `>_` prompt in Ink. The three plain cells take the text colour, so the same
 * drawing is right on Paper and on Terminal. Never rounded, recoloured or
 * shadowed, and never drawn under 16px.
 */
withDefaults(defineProps<{ size?: number }>(), { size: 24 });
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 64 64" role="img" aria-label="Cipi" class="shrink-0">
    <rect x="2" y="2" width="28" height="28" fill="currentColor" />
    <rect x="34" y="2" width="28" height="28" fill="#84CC16" />
    <rect x="2" y="34" width="28" height="28" fill="currentColor" />
    <rect x="34" y="34" width="28" height="28" fill="currentColor" />
    <path d="M40 9 L47 16 L40 23" fill="none" stroke="#14201A" stroke-width="4" stroke-linecap="square" />
    <rect x="49" y="20" width="8" height="4" fill="#14201A" />
  </svg>
</template>
