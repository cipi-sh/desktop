import { inject, provide, type ComputedRef, type InjectionKey } from "vue";

import type { App } from "./app";

/** The app a section is about. The app's page provides it once it is read, so
 *  a section always has one. */
export interface AppContext {
  readonly name: string;
  app: ComputedRef<App>;
  /** What reads it again: `refresh: [key]` in `useActions().run`. */
  readonly key: string;
  /** Its place in the API: `path("deploy")` is `/apps/shop/deploy`. */
  path: (...rest: (string | number)[]) => string;
  /** The name for something read of this app: `data("env")`. */
  data: (name: string) => string;
}

const KEY: InjectionKey<AppContext> = Symbol("app");

export const provideApp = (context: AppContext): void => provide(KEY, context);

export function useApp(): AppContext {
  const context = inject(KEY, null);
  if (!context) throw new Error("useApp() outside an app's page");
  return context;
}
