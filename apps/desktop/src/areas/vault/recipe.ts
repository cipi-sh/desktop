/** How the user likes passwords made. Only the choices are kept, never a password. */
import { reactive, watch } from "vue";

import type { Recipe } from "./api";

type Characters = Extract<Recipe, { kind: "characters" }>;
type Words = Extract<Recipe, { kind: "words" }>;

export interface RecipeChoices {
  kind: Recipe["kind"];
  characters: Characters;
  words: Words;
}

export const LENGTH = { min: 8, max: 64 };
export const COUNT = { min: 3, max: 10 };

const KEY = "cipi.vault.recipe";

const DEFAULTS: RecipeChoices = {
  kind: "characters",
  characters: {
    kind: "characters",
    length: 20,
    lowercase: true,
    uppercase: true,
    digits: true,
    symbols: true,
    readable: false,
  },
  words: { kind: "words", count: 5, separator: "-", capitalize: false, digit: false },
};

const between = (n: unknown, { min, max }: { min: number; max: number }, or: number): number =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : or;

/** Whatever was stored, made into choices that work. */
export function readRecipe(stored: string | null): RecipeChoices {
  const out = structuredClone(DEFAULTS);
  try {
    const found = JSON.parse(stored ?? "{}") as Partial<RecipeChoices>;
    if (found.kind === "words") out.kind = "words";
    Object.assign(out.characters, found.characters, { kind: "characters" });
    Object.assign(out.words, found.words, { kind: "words" });
  } catch {
    return structuredClone(DEFAULTS);
  }
  out.characters.length = between(out.characters.length, LENGTH, DEFAULTS.characters.length);
  out.words.count = between(out.words.count, COUNT, DEFAULTS.words.count);
  return out;
}

export function theRecipe(choices: RecipeChoices): Recipe {
  return choices.kind === "words" ? choices.words : choices.characters;
}

let choices: RecipeChoices | null = null;

export function useRecipe(): RecipeChoices {
  if (!choices) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      stored = null;
    }
    const made = reactive(readRecipe(stored));
    watch(made, () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(made));
      } catch {
        /* A private window: the choice lasts until the app closes. */
      }
    });
    choices = made;
  }
  return choices;
}
