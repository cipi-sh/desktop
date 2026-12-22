import type { Connector, Section } from "../api";

/** The connectors are written for the web panel of a Cipi server. Here the
 *  servers are in this app, and the calls come from this computer. */
const RULES: readonly [RegExp, string][] = [
  [/\ba server of the panel by\b/g, "one of your servers by"],
  [/\bthe panel server's address\b/g, "the public address of this computer"],
  [/\bof the server the panel runs on\b/g, "of this computer"],
  [/\b[Tt]he panel(?= (?:reads|calls|makes|writes|shows|keeps|needs|manages|then lists)\b)/g, "Cipi"],
  [/\baccount in the panel\b/g, "account in Cipi"],
  [/\bthis one in the panel\b/g, "this one in Cipi"],
];

export const reword = (text: string): string => RULES.reduce((said, [from, to]) => said.replace(from, to), text);

const maybe = (text: string | null): string | null => (text === null ? null : reword(text));
const inFields = <T extends { help: string | null }>(fields: T[]): T[] => fields.map((f) => ({ ...f, help: maybe(f.help) }));
const inActions = <T extends { confirm: string | null; fields: Section["filters"] }>(actions: T[]): T[] =>
  actions.map((a) => ({ ...a, confirm: maybe(a.confirm), fields: inFields(a.fields) }));

export const rewordConnector = (c: Connector): Connector => ({
  ...c,
  description: reword(c.description),
  also_in: Object.fromEntries(Object.entries(c.also_in).map(([key, text]) => [key, reword(text)])),
  instructions: c.instructions.map(reword),
  fields: inFields(c.fields),
});

export const rewordSection = (s: Section): Section => ({
  ...s,
  description: maybe(s.description),
  actions: inActions(s.actions),
  toolbar: inActions(s.toolbar),
  filters: inFields(s.filters),
});
