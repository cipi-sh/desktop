/** What to do on the page of an SSH server before a database behind it opens. */
export interface SshStep {
  path: string;
  /** What the button says. */
  label: string;
}

const LABELS: Record<string, string> = {
  host_key_unknown: "Check the key in SSH",
  host_key_changed: "Check the key in SSH",
  needs_answer: "Open the server in SSH",
};

/** The step that gets past `code`. Null when SSH is not what stopped it. */
export function sshStep(code: string | null | undefined, sshId: string | null | undefined): SshStep | null {
  const label = code ? LABELS[code] : undefined;
  return sshId && label ? { path: `/vault/ssh/${sshId}`, label } : null;
}
