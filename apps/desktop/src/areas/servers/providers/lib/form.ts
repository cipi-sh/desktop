import type { Field } from "../api";

export type Value = string | boolean | string[];
export type Values = Record<string, Value>;

const isTrue = (value: unknown): boolean => value === true || value === 1 || value === "1" || value === "true";

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";

/** What a form starts with: what is known, else the default of the field. */
export function startValues(fields: readonly Field[], known: Record<string, unknown> = {}): Values {
  return Object.fromEntries(
    fields.map((field): [string, Value] => {
      const value = known[field.name] ?? field.default;
      if (field.type === "checkbox") return [field.name, isTrue(value)];
      if (field.type === "multiselect") return [field.name, Array.isArray(value) ? value.map(textOf) : []];
      return [field.name, textOf(value)];
    }),
  );
}

export const isBlank = (value: Value | undefined): boolean =>
  value === undefined || (typeof value === "string" && value.trim() === "") || (Array.isArray(value) && value.length === 0);

/** A name inside a sentence: "API token" keeps its capitals, "Name" does not. */
export const inSentence = (label: string): string =>
  /^[A-Z][^A-Z]*$/.test(label.split(/\s/)[0] ?? "") ? label.charAt(0).toLowerCase() + label.slice(1) : label;

/** What is wrong with each field. `stored` are secrets that may stay empty. */
export function problemsIn(
  fields: readonly Field[],
  values: Values,
  stored: readonly string[] = [],
): Record<string, string> {
  const found: Record<string, string> = {};
  for (const field of fields) {
    const value = values[field.name];
    if (isBlank(value)) {
      if (!field.required || field.type === "checkbox" || stored.includes(field.name)) continue;
      const choosing = field.type === "select" || field.type === "multiselect";
      found[field.name] = choosing ? "Choose one" : `Enter the ${inSentence(field.label)}`;
      if (field.type === "multiselect") found[field.name] = "Choose at least one";
    } else if (field.type === "number" && !/^-?\d+$/.test(String(value).trim())) {
      found[field.name] = "Enter a whole number";
    }
  }
  return found;
}

/** The values as the connector takes them. One left empty goes as an empty
 *  text: when it is missing the connector puts its default back. */
export function inputOf(fields: readonly Field[], values: Values): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((field) => {
      const value = values[field.name] ?? "";
      if (typeof value !== "string") return [field.name, value];
      return [field.name, field.type === "textarea" ? value : value.trim()];
    }),
  );
}
