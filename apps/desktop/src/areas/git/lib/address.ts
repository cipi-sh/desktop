/** The folder name a clone of `url` gets: `shop` for `git@github.com:acme/shop.git`. */
export function nameOf(url: string): string {
  const tidy = url.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/\.git$/i, "");
  return (/[^/:\\]+$/.exec(tidy)?.[0] ?? "").replace(/[^\w.-]+/g, "-");
}

/** `acme/shop`, as GitHub writes it, becomes an address; so does a page of it. */
export function completeAddress(text: string): string {
  const tidy = text.trim();
  if (/^[\w-]+\/[\w.-]+$/.test(tidy)) return `https://github.com/${tidy}.git`;
  const page = /^(?:https?:\/\/)?((?:www\.)?(?:github\.com|bitbucket\.org))\/([\w-]+)\/([\w.-]+)(?:[/?#].*)?$/i.exec(tidy);
  if (page && !/@/.test(tidy)) return `https://${page[1].replace(/^www\./i, "")}/${page[2]}/${page[3].replace(/\.git$/, "")}.git`;
  return tidy;
}
