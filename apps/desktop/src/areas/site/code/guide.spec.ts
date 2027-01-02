import { expect, it } from "vitest";

import page from "../../../../../../docs/guide/code-editor.md?raw";
import { COMMANDS, GROUPS, keysOf, mouse } from "./commands";
import { keyLabel } from "./keys";

const START = "<!-- keys: written from apps/desktop/src/areas/site/code/commands.ts -->";
const END = "<!-- /keys -->";

const kbd = (keys: string[]): string => keys.map((k) => k.split(" ").map((s) => `<kbd>${s.replace("\\", "&#92;").replace("`", "&#96;")}</kbd>`).join(" ")).join(", ");
const row = (title: string, mac: string[], linux: string[]): string => `| ${title} | ${kbd(mac)} | ${kbd(linux)} |`;
const table = (title: string, rows: string[]): string => `### ${title}\n\n| | Mac | Linux |\n|---|---|---|\n${rows.join("\n")}`;

/** `npx vitest run guide -u` writes them again. */
it("has all its keys in the guide", async () => {
  const tables = GROUPS.map((group) =>
    table(group, COMMANDS.filter((c) => c.group === group).map((c) => row(c.title, keysOf(c, true).map((k) => keyLabel(k, true)), keysOf(c, false).map((k) => keyLabel(k, false))))),
  );
  const onLinux = mouse(false);
  tables.push(table("With the mouse", mouse(true).map((m, i) => row(m.title, [m.keys], [onLinux[i]?.keys ?? ""]))));
  const wanted = `${page.slice(0, page.indexOf(START))}${START}\n\n${tables.join("\n\n")}\n\n${page.slice(page.indexOf(END))}`;
  await expect(wanted).toMatchFileSnapshot("../../../../../../docs/guide/code-editor.md");
});
