import { shallowRef } from "vue";

import type { Environment } from "../api";
import type { Found } from "./api";

/** A question before something that cannot simply be undone. */
export interface Question {
  title: string;
  body: string;
  /** What it is about, one a line: statements, or what they take away. */
  lines?: string[];
  /** The lines are SQL. */
  code?: boolean;
  confirmLabel: string;
  tone?: "danger" | "primary";
  /** Has to be typed before the answer can be yes. */
  typeName?: string;
}

interface Asked extends Question {
  answer: (yes: boolean) => void;
}

const asked = shallowRef<Asked | null>(null);

/** Asks, and resolves to whether the user agreed. A question that is still
 *  open is answered with no. */
export function ask(question: Question): Promise<boolean> {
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

/** The question on screen, for the dialog. */
export const useAsked = () => asked;

/** The one who is asked: a connection. */
export interface Subject {
  name: string;
  environment: Environment;
}

const CHANGES = new Set(["write", "schema", "admin"]);

/** What to ask before statements run; null when they can simply run. What
 *  takes something away for good always asks, on a production connection
 *  everything that changes something does. */
export function questionFor(subject: Subject, statements: Pick<Found, "sql" | "effect" | "danger">[]): Question | null {
  const dangers = statements.filter((s) => s.danger).map((s) => `This ${s.danger}`);
  const production = subject.environment === "production";
  const writes = statements.filter((s) => CHANGES.has(s.effect));
  if (dangers.length) {
    return {
      title: production ? `Run this on ${subject.name}, in production?` : dangers.length === 1 ? "Run this statement?" : `Run ${dangers.length} statements like this?`,
      body: dangers.length === 1 ? "There is no way back once it is done." : "There is no way back once they are done.",
      lines: dangers,
      confirmLabel: "Run it",
      tone: "danger",
      ...(production ? { typeName: subject.name } : {}),
    };
  }
  if (production && writes.length) {
    return {
      title: `Change ${subject.name}, in production?`,
      body: writes.length === 1 ? "This statement changes a production database." : `${writes.length} statements change a production database.`,
      lines: writes.map((s) => s.sql),
      code: true,
      confirmLabel: "Run it",
      tone: "danger",
    };
  }
  return null;
}
