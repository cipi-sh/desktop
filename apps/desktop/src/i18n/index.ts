/**
 * The GUI's text (vue-i18n, Composition API).
 *
 * Cipi speaks English only. The Local area's wording lives in one catalog, so
 * plurals and interpolation are handled in one place; the other areas keep
 * their text next to their markup.
 *
 * Components use `$t` in templates and `useI18n()` in `<script setup>`.
 * Composables and plain TS modules use the global {@link t} exported here,
 * never `useI18n()`, because they also run outside a component setup.
 */
import { createI18n } from "vue-i18n";

import en from "./locales/en.json";

/** The catalog's shape. */
export type MessageSchema = typeof en;

/** The app-wide i18n instance, installed as a plugin in `main.ts`. */
export const i18n = createI18n<[MessageSchema], "en", false>({
  legacy: false,
  locale: "en",
  fallbackLocale: "en",
  messages: { en },
  missingWarn: import.meta.env.DEV,
  fallbackWarn: false,
});

/** Translate a key with the global composer, for code outside components. */
export const t = i18n.global.t;
