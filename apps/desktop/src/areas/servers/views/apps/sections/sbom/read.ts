export interface Component {
  ecosystem: string;
  group?: string | null;
  name: string;
  version?: string;
  purl?: string;
  licenses?: string[];
  dev?: boolean;
}
export interface Sbom {
  release: string;
  commit?: string | null;
  generated_at?: string;
  sources?: string[];
  warnings?: string[];
  counts?: Record<string, number>;
  total: number;
  components?: Component[];
}
export interface Row {
  key: string;
  ecosystem: string;
  name: string;
  /** What kind of WordPress part it is: "plugin". */
  kind: string;
  version: string;
  licence: string;
  dev: boolean;
  purl: string;
}

const NAMES: Record<string, string> = { composer: "Composer", npm: "npm", cargo: "Cargo", golang: "Go", go: "Go", wordpress: "WordPress", php: "PHP" };
export const ecosystemName = (id: string): string => NAMES[id] ?? id;

export function rowsOf(sbom: Sbom): Row[] {
  return (sbom.components ?? []).map((c, i) => {
    const part = /^wordpress-(.+)$/.exec(c.group ?? "")?.[1] ?? "";
    return {
      key: `${c.purl ?? c.name}/${i}`,
      ecosystem: c.ecosystem,
      name: c.group && !part ? `${c.group}/${c.name}` : c.name,
      kind: part,
      version: c.version ?? "",
      licence: (c.licenses ?? []).join(", "),
      dev: !!c.dev,
      purl: c.purl ?? "",
    };
  });
}

/** Every word has to be somewhere: in the name, the version, the licence or the kind. */
export function matching(rows: readonly Row[], ecosystem: string, filter: string): Row[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => (!ecosystem || row.ecosystem === ecosystem) && words.every((word) => `${row.name} ${row.kind} ${row.version} ${row.licence}`.toLowerCase().includes(word)));
}
