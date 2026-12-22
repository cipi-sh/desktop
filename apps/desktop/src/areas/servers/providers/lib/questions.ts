import type { Question } from "../../ui/confirm";
import type { Action, Section } from "../api";
import { iconOf, isIrreversible } from "./look";

/** What to ask before an action without a form runs, or null when it may just
 *  run. A deletion that takes data along wants the name typed. `about` is the
 *  row by its name, empty for something about the whole list. */
export function questionFor(section: Section, action: Action, about: string, name = about): Question | null {
  if (!action.confirm && !action.danger) return null;
  const typed = name !== "" && isIrreversible(section, action);
  return {
    title: about ? `${action.label} ${about}?` : `${action.label}?`,
    body: action.confirm ?? "This cannot be undone.",
    action: action.label,
    calm: !action.danger,
    icon: iconOf(action.icon),
    ...(typed ? { name } : {}),
  };
}
