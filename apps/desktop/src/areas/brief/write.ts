import { makeFile, readFile, trashFile, writeFile } from "@/areas/site/api";
import type { IpcError } from "@/ipc/client";

import { AGENT_FILES, type Pointer } from "./lib/guide";

/** Writes a file of the project, with the folder it is in if need be. */
export async function write(site: string, path: string, text: string, stamp: string | null = null): Promise<string> {
  try {
    return await writeFile(site, path, text, stamp);
  } catch (e) {
    if ((e as IpcError).code !== "not_found" || stamp !== null) throw e;
    await makeFile(site, path.slice(0, path.lastIndexOf("/")), true).catch((again: IpcError) => {
      if (again.code !== "exists") throw again;
    });
    return writeFile(site, path, text, null);
  }
}
export const textOf = (site: string, path: string): Promise<{ text: string; stamp: string } | null> =>
  readFile(site, path).catch((e: IpcError) => {
    if (e.code === "not_found") return null;
    throw e;
  });


/** Says in the files every assistant reads where to look, or takes it away. */
export async function tell(site: string, pointer: Pointer, yes: boolean): Promise<void> {
  for (const file of AGENT_FILES) {
    const now = await textOf(site, file);
    // One that leads to the other says it already.
    if (yes && now && (pointer.known(now.text) || /^@(\.\/)?AGENTS\.md\s*$/m.test(now.text))) continue;
    const next = pointer.point(now?.text ?? "", yes);
    if (next === (now?.text ?? "")) continue;
    if (next) await write(site, file, next, now?.stamp ?? null);
    else await trashFile(site, file);
  }
}
export const told = async (site: string, pointer: Pointer): Promise<boolean> =>
  (await Promise.all(AGENT_FILES.map((f) => textOf(site, f).catch(() => null)))).some((t) => t && pointer.known(t.text));
