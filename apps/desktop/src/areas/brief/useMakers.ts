import { makeFile } from "@/areas/site/api";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { FOLDER, takeFiles } from "./api";
import { inText } from "./draw/mermaid";
import { empty, writeDrawing } from "./draw/model";
import { fileOf, freeName, slug, stem, today, withTitle } from "./lib/files";
import { useBriefs } from "./store";
import type { Project } from "./useProjects";

export interface Makers {
  /** Keeps a thought. The first words are its title when it is a long one. */
  note: (text: string) => Promise<string | null>;
  drawing: (title?: string) => Promise<string | null>;
  /** Adds files: those given, or asks which. None only makes their folder. */
  files: (paths?: string[]) => Promise<string[]>;
}

export function useMakers(project: () => Project): Makers {
  const toast = useToast();
  const { put, look } = useBriefs();
  const names = (folder: string): string[] => (project().brief?.pieces ?? []).filter((p) => p.path.startsWith(`${folder}/`)).map((p) => fileOf(p.path));
  const attempt = async <T>(what: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch (e) {
      toast.error(what, (e as IpcError).message);
      return null;
    }
  };
  return {
    note: (text) => attempt("Couldn't keep it", async () => {
      const [first = "", ...rest] = text.trim().split("\n");
      const short = first.length <= 90;
      const title = short ? first.replace(/^#+\s*/, "") : `${first.slice(0, 70).replace(/\s+\S*$/, "")}…`;
      const path = `notes/${freeName(`${today()}-${slug(title) || "thought"}`, names("notes"), ".md")}`;
      await put(project().id, path, withTitle(title, short ? rest.join("\n") : text));
      return path;
    }),
    drawing: (title = "How it works") => attempt("Couldn't start the drawing", async () => {
      const free = freeName(slug(title) || "drawing", names("drawings").map(stem));
      const number = /-(\d+)$/.exec(free)?.[1];
      const path = `drawings/${free}`;
      await put(project().id, `${path}.json`, writeDrawing(empty()));
      await put(project().id, `${path}.md`, inText(withTitle(number ? `${title} ${number}` : title, ""), empty()));
      return path;
    }),
    files: async (paths) => {
      let chosen = paths;
      if (!chosen) {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const asked = await open({ multiple: true, title: "Add to the brief" });
        chosen = Array.isArray(asked) ? asked : asked ? [asked] : [];
        if (!chosen.length) return [];
      }
      if (!chosen.length) {
        await makeFile(project().id, `${FOLDER}/documents`, true).catch(() => {});
        return [];
      }
      const went = await attempt("Couldn't add the files", () => takeFiles(project().id, chosen));
      await look([project().id]).catch(() => {});
      if (went?.length) toast.success(went.length === 1 ? `Added ${fileOf(went[0]!)}` : `Added ${went.length} files`);
      return went ?? [];
    },
  };
}
