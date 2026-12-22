import { FolderTree, SquareTerminal } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { address } from "./lib";
import { openSsh, sessionPath } from "./open";
import { useSessions } from "./sessions";
import { useSsh } from "./useSsh";

const GROUP = "SSH";

/** What the command palette offers about SSH. */
export function sshCommands(): Command[] {
  const ssh = useSsh();
  const pages: Command[] = [
    { path: "/vault/ssh", title: "SSH connections" },
    { path: "/vault/ssh/new", title: "New SSH connection" },
    { path: "/vault/ssh/keys", title: "SSH keys" },
    { path: "/vault/ssh/known-hosts", title: "Known hosts" },
  ].map(({ path, title }) => ({
    id: `ssh:${path}`,
    title,
    group: GROUP,
    icon: SquareTerminal,
    scopes: ["main"],
    inPalette: true,
    run: (ctx) => ctx.push(path),
  }));
  const open: Command[] = useSessions().sessions.value.map((s) => ({
    id: `ssh:session:${s.key}`,
    title: `Go to the ${s.view === "files" ? "files" : "terminal"} of ${s.name}`,
    detail: s.address,
    group: GROUP,
    icon: SquareTerminal,
    scopes: ["main"],
    inPalette: true,
    run: (ctx) => ctx.push(sessionPath(s.key)),
  }));
  const saved: Command[] = ssh.connections.value.flatMap((c) => {
    const common = {
      detail: [address(c), ssh.projectName(c.project_id)].filter(Boolean).join(" · "),
      keywords: ["ssh", c.environment === "none" ? "" : c.environment, ...c.tags].join(" "),
      group: GROUP,
      scopes: ["main"] as Command["scopes"],
      inPalette: true,
      onSearch: true,
    };
    return [
      {
        ...common,
        id: `ssh:terminal:${c.id}`,
        title: `Connect to ${c.name}`,
        icon: SquareTerminal,
        run: () => void openSsh({ itemId: c.id }),
      },
      {
        ...common,
        id: `ssh:files:${c.id}`,
        title: `Files on ${c.name}`,
        icon: FolderTree,
        run: () => void openSsh({ itemId: c.id, view: "files" }),
      },
    ];
  });
  return [...open, ...pages, ...saved];
}
