import { reactive } from "vue";

import type { Choice, Field } from "../api";
import { problemOf } from "./problem";

export interface Choices {
  options: Choice[];
  loading: boolean;
  problem: string | null;
}

export interface AllChoices {
  of: (field: Field) => Choices;
  load: (fields: readonly Field[]) => void;
  again: (field: Field) => void;
}

/** The choices of the fields of a form. The ones a provider makes (regions,
 *  sizes, accounts) are asked for one by one, so a slow one holds up only its
 *  own field. */
export function useChoices(ask: (field: Field) => Promise<Choice[]>): AllChoices {
  const asked = reactive(new Map<string, Choices>());

  function again(field: Field): void {
    asked.set(field.name, { options: [], loading: true, problem: null });
    const mine = asked.get(field.name);
    const put = (state: Choices): void => {
      if (asked.get(field.name) === mine) asked.set(field.name, state);
    };
    ask(field).then(
      (options) => put({ options, loading: false, problem: null }),
      (e: unknown) => put({ options: [], loading: false, problem: problemOf(e).message }),
    );
  }

  return {
    of: (field) =>
      field.dynamic_options
        ? (asked.get(field.name) ?? { options: [], loading: true, problem: null })
        : { options: field.options ?? [], loading: false, problem: null },
    load(fields) {
      asked.clear();
      fields.filter((f) => f.dynamic_options).forEach(again);
    },
    again,
  };
}
