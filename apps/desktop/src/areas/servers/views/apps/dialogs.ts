import { inject, provide, ref, type InjectionKey, type Ref } from "vue";

/** The dialogs about a whole app. Its page has them; its sections open them. */
export interface AppDialogs {
  editing: Ref<boolean>;
  cloning: Ref<boolean>;
}

const KEY: InjectionKey<AppDialogs> = Symbol("app-dialogs");

export function provideDialogs(): AppDialogs {
  const dialogs = { editing: ref(false), cloning: ref(false) };
  provide(KEY, dialogs);
  return dialogs;
}

export const useDialogs = (): AppDialogs => inject(KEY, () => ({ editing: ref(false), cloning: ref(false) }), true);
