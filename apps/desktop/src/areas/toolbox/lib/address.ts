/** The parts of an address, each with what it is. */
export interface Parts {
  rows: { label: string; value: string }[];
  query: { name: string; value: string }[];
}

export function readAddress(text: string): Parts {
  let url: URL;
  const clean = text.trim();
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(clean) && !/^[\w.-]+:\d+([/?#]|$)/.test(clean) ? clean : `https://${clean}`);
  } catch {
    throw new Error("This is not an address.");
  }
  const rows = [
    { label: "Scheme", value: url.protocol.replace(/:$/, "") },
    { label: "User", value: decode(url.username) },
    { label: "Password", value: decode(url.password) },
    { label: "Host", value: url.hostname },
    { label: "Port", value: url.port },
    { label: "Path", value: decode(url.pathname) },
    { label: "Fragment", value: decode(url.hash.slice(1)) },
  ];
  return { rows: rows.filter((r) => r.value), query: [...url.searchParams].map(([name, value]) => ({ name, value })) };
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The address with other parameters. */
export function withQuery(text: string, query: readonly { name: string; value: string }[]): string {
  const [, before = "", hash] = /^([^#]*)(?:#(.*))?$/s.exec(text.trim()) ?? [];
  const search = new URLSearchParams(query.filter((p) => p.name).map((p) => [p.name, p.value])).toString();
  return `${before.split("?")[0]}${search ? `?${search}` : ""}${hash === undefined ? "" : `#${hash}`}`;
}
