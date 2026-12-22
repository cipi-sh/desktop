/** `author:alex checkout` as what git is asked for. */
export function splitSearch(text: string): { search: string | null; author: string | null } {
  let author: string | null = null;
  const search = text
    .replace(/(?:^|\s)author:(?:"([^"]*)"?|(\S*))/i, (_, quoted?: string, word?: string) => {
      author = (quoted ?? word ?? "").trim() || null;
      return " ";
    })
    .trim();
  return { search: search || null, author };
}
