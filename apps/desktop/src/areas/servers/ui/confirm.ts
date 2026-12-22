import { ref, type Component } from "vue";

export interface Question {
  title: string;
  /** What happens, and what does not come back. */
  body: string;
  /** The button, which says what happens: "Remove key". */
  action: string;
  /** Not destructive, only worth a second look. */
  calm?: boolean;
  icon?: Component;
  /** For what cannot be undone: the name to type first. */
  name?: string;
}

/** The question on screen; `ConfirmHost` shows it. */
export const asked = ref<(Question & { answer: (yes: boolean) => void }) | null>(null);

/** Asks before something destructive. `if (!(await confirm({ … }))) return;` */
export function confirm(question: Question): Promise<boolean> {
  asked.value?.answer(false);
  return new Promise((resolve) => {
    asked.value = {
      ...question,
      answer: (yes) => {
        asked.value = null;
        resolve(yes);
      },
    };
  });
}
