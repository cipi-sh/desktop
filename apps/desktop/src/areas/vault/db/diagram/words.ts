/** The drawing in the words of other tools: it goes in a README, in Docs, or
 *  in dbdiagram.io. */
import type { Card, Tie } from "./model";

const quoted = (name: string): string => (/^[A-Za-z_]\w*$/.test(name) ? name : `"${name.replace(/"/g, "'")}"`);

export function toMermaid(cards: readonly Card[], ties: readonly Tie[]): string {
  const here = new Set(cards.map((c) => c.id));
  const word = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w()[\]-]+/g, "_").replace(/^(?![A-Za-z])/, "t_");
  const out = ["erDiagram"];
  for (const t of ties) {
    if (!here.has(t.from) || !here.has(t.to)) continue;
    out.push(`  ${quoted(t.to)} ${t.empty ? "|o" : "||"}${t.guess ? ".." : "--"}${t.single ? "o|" : "o{"} ${quoted(t.from)} : "${t.key.columns.join(", ")}"`);
  }
  for (const c of cards) {
    if (!c.lines.length) {
      out.push(`  ${quoted(c.id)}`);
      continue;
    }
    out.push(`  ${quoted(c.id)} {`);
    for (const l of c.lines) {
      const keys = [l.primary ? "PK" : "", l.foreign ? "FK" : "", l.unique ? "UK" : ""].filter(Boolean).join(", ");
      out.push(`    ${word(l.type.replace(/\?$/, "") || "any")} ${word(l.name)}${keys ? ` ${keys}` : ""}${l.comment ? ` "${l.comment.replace(/["\n]/g, "'")}"` : ""}`);
    }
    out.push("  }");
  }
  return `${out.join("\n")}\n`;
}

export function toDbml(cards: readonly Card[], ties: readonly Tie[]): string {
  const here = new Set(cards.map((c) => c.id));
  const full = (card: Card): string => [card.table.schema, card.table.name].filter(Boolean).map(quoted).join(".");
  const byId = new Map(cards.map((c) => [c.id, c]));
  const note = (text: string): string => `note: '${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, " ")}'`;
  const out = cards.map((c) => {
    const lines = c.lines.map((l) => {
      const type = l.type_name.replace(/\?$/, "") || "any";
      const said = [l.primary ? "pk" : "", !l.nullable && !l.primary ? "not null" : "", l.unique ? "unique" : "", l.comment ? note(l.comment) : ""].filter(Boolean);
      return `  ${quoted(l.name)} ${/^[\w(),]+$/.test(type) ? type : `"${type.replace(/"/g, "'")}"`}${said.length ? ` [${said.join(", ")}]` : ""}`;
    });
    return `Table ${full(c)} {\n${lines.join("\n")}${c.table.comment ? `\n  ${note(c.table.comment).replace("note", "Note")}` : ""}\n}\n`;
  });
  const columns = (names: readonly string[]): string => (names.length === 1 ? quoted(names[0]!) : `(${names.map(quoted).join(", ")})`);
  for (const t of ties) {
    if (!here.has(t.from) || !here.has(t.to)) continue;
    const rules = [["delete", t.key.on_delete], ["update", t.key.on_update]].filter(([, r]) => r && r !== "NO ACTION").map(([on, r]) => `${on}: ${r!.toLowerCase()}`);
    out.push(`Ref: ${full(byId.get(t.from)!)}.${columns(t.key.columns)} ${t.single ? "-" : ">"} ${full(byId.get(t.to)!)}.${columns(t.key.to_columns)}${rules.length ? ` [${rules.join(", ")}]` : ""}`);
  }
  return `${out.join("\n")}\n`;
}
