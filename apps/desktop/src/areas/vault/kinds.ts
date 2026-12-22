/** The kinds of item: their words, their icons and an empty one of each. */
import { Database, FileText, Globe, KeyRound, SquareTerminal, Ticket } from "lucide-vue-next";
import type { Component } from "vue";

import type { Engine, Environment, ItemData, ItemDraft, ItemKind } from "./api";

export interface KindFacts {
  kind: ItemKind;
  /** "password", as in "New password". */
  one: string;
  /** "Passwords", as in the sidebar. */
  many: string;
  icon: Component;
  /** Its page in the sidebar. */
  path: string;
}

export const KINDS: Record<ItemKind, KindFacts> = {
  login: { kind: "login", one: "password", many: "Passwords", icon: Globe, path: "/vault/passwords" },
  token: { kind: "token", one: "token", many: "Tokens", icon: Ticket, path: "/vault/tokens" },
  note: { kind: "note", one: "note", many: "Notes", icon: FileText, path: "/vault/notes" },
  ssh: { kind: "ssh", one: "SSH connection", many: "SSH", icon: SquareTerminal, path: "/vault/ssh" },
  database: { kind: "database", one: "database", many: "Databases", icon: Database, path: "/vault/databases" },
  ssh_key: { kind: "ssh_key", one: "SSH key", many: "SSH keys", icon: KeyRound, path: "/vault/keys" },
};

/** In the order of the sidebar and of the "New" menu. */
export const KIND_ORDER: ItemKind[] = ["login", "token", "note", "ssh", "database", "ssh_key"];

export const ENGINES: Record<Engine, string> = {
  mysql: "MySQL",
  mariadb: "MariaDB",
  postgres: "PostgreSQL",
  sqlite: "SQLite",
  redis: "Redis",
};

export const ENVIRONMENTS: Record<Environment, string> = {
  none: "",
  production: "Production",
  staging: "Staging",
  development: "Development",
};

export function emptyData(kind: ItemKind): ItemData {
  switch (kind) {
    case "login":
      return { kind, username: "", password: "", urls: [""], totp: "", fields: [], history: [] };
    case "token":
      return { kind, secret: "", url: "", expires_on: "" };
    case "note":
      return { kind };
    case "ssh":
      return {
        kind,
        host: "",
        port: 22,
        username: "",
        auth: { method: "agent" },
        jump_id: null,
        directory: "",
        startup_command: "",
        environment: "none",
      };
    case "ssh_key":
      return { kind, private_key: "", passphrase: "", public_key: "", fingerprint: "", algorithm: "" };
    case "database":
      return {
        kind,
        engine: "mysql",
        host: "",
        port: 3306,
        username: "",
        password: "",
        database: "",
        path: "",
        tls: "prefer",
        ssh_id: null,
        read_only: false,
        environment: "none",
      };
  }
}

export function emptyDraft(kind: ItemKind, place: { project_id?: string | null; folder?: string } = {}): ItemDraft {
  return {
    id: null,
    project_id: place.project_id ?? null,
    folder: place.folder ?? "",
    name: "",
    favorite: false,
    tags: [],
    notes: "",
    data: emptyData(kind),
  };
}

export function isKind(text: unknown): text is ItemKind {
  return typeof text === "string" && text in KINDS;
}

/** Where a connection opens; the SSH and database pages own these. */
export function connectPath(item: { id: string; kind: ItemKind }): string | null {
  if (item.kind === "ssh") return `/vault/ssh/${item.id}`;
  if (item.kind === "database") return `/vault/databases/${item.id}`;
  return null;
}
