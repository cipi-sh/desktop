/** The vault's lists: their addresses, titles and what to say when empty. */
import { FileText, Globe, History, KeyRound, Star, Ticket, Trash2, Vault } from "lucide-vue-next";
import type { Component } from "vue";

import type { ItemKind } from "./api";
import type { Section } from "./lists";

export interface SectionFacts {
  section: Section;
  title: string;
  icon: Component;
  /** The one kind it lists. */
  kind: ItemKind | null;
  empty: { title: string; text: string };
}

export const SECTIONS: Record<Section, SectionFacts> = {
  all: {
    section: "all",
    title: "All items",
    icon: Vault,
    kind: null,
    empty: {
      title: "One place for every password, server and database",
      text: "Everything is encrypted and stays on this computer. Start with one item, or bring in what you have in another password manager.",
    },
  },
  favourites: {
    section: "favourites",
    title: "Favourites",
    icon: Star,
    kind: null,
    empty: { title: "No favourites yet", text: "Press the star of what you use every day, and find it here." },
  },
  recent: {
    section: "recent",
    title: "Recent",
    icon: History,
    kind: null,
    empty: { title: "Nothing used yet", text: "What you copy, open or connect to shows up here, the latest first." },
  },
  login: {
    section: "login",
    title: "Passwords",
    icon: Globe,
    kind: "login",
    empty: {
      title: "No passwords yet",
      text: "Keep the username, the password and the one-time code of a site together, and copy each with a key.",
    },
  },
  token: {
    section: "token",
    title: "Tokens",
    icon: Ticket,
    kind: "token",
    empty: {
      title: "No tokens yet",
      text: "Keep API tokens with the day they expire: Cipi marks them two weeks before.",
    },
  },
  note: {
    section: "note",
    title: "Notes",
    icon: FileText,
    kind: "note",
    empty: { title: "No notes yet", text: "Recovery codes, licence keys, how to restart that old server: encrypted like the rest." },
  },
  ssh_key: {
    section: "ssh_key",
    title: "SSH keys",
    icon: KeyRound,
    kind: "ssh_key",
    empty: {
      title: "No SSH keys yet",
      text: "Paste a private key or choose its file. SSH connections use it from here, without a copy on the disk.",
    },
  },
  trash: {
    section: "trash",
    title: "Trash",
    icon: Trash2,
    kind: null,
    empty: { title: "The trash is empty", text: "What you throw away waits here until you delete it for good." },
  },
};

const PATHS: Record<string, Section> = {
  "": "all",
  favourites: "favourites",
  recent: "recent",
  passwords: "login",
  tokens: "token",
  notes: "note",
  keys: "ssh_key",
  trash: "trash",
};

/** For the route's pattern. */
export const SECTION_PATHS = Object.keys(PATHS).filter(Boolean).join("|");

export function sectionOf(param: unknown): SectionFacts {
  return SECTIONS[PATHS[typeof param === "string" ? param : ""] ?? "all"];
}
