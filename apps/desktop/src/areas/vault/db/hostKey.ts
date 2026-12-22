const CODES = ["host_key_unknown", "host_key_changed"];

/**
 * The page with the key of the SSH server a database is reached through, when
 * that key is what stopped the connection. Null when it was something else.
 */
export function keyToCheck(code: string | null | undefined, sshId: string | null | undefined): string | null {
  return sshId && code && CODES.includes(code) ? `/vault/ssh/${sshId}` : null;
}
