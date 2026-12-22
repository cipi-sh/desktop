import { useToast } from "@/composables/useToast";
import { pickDirectory } from "@/ipc/client";

import { gitAdd, gitInit, type Repository } from "../api";
import { useRepositories } from "../store";
import { problemOf } from "./problem";
import { splitPath } from "./words";

async function include(work: (path: string) => Promise<Repository>, folder: string): Promise<Repository | null> {
  try {
    const repository = await work(folder);
    useRepositories().include(repository);
    return repository;
  } catch (e) {
    const problem = problemOf(e);
    if (work === gitAdd && problem.code === "not_a_repository") {
      useToast().info(`${splitPath(folder).name} is not a repository yet`, "Start one in it to follow its changes.", 10_000, {
        label: "Start one",
        run: () => void include(gitInit, folder),
      });
    } else useToast().error(problem.message);
    return null;
  }
}

async function choose(work: (path: string) => Promise<Repository>): Promise<Repository | null> {
  const folder = await pickDirectory().catch(() => null);
  return folder ? include(work, folder) : null;
}

/** Asks for a folder and puts its repository in the list. */
export const addFolder = (): Promise<Repository | null> => choose(gitAdd);
/** Asks for a folder and starts a repository in it. */
export const createRepository = (): Promise<Repository | null> => choose(gitInit);
