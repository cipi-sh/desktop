# Gate page assets

Styles and fonts for the site-process gate pages (starting, failed,
unavailable) built in `src/pure/warmup.rs`. Everything is inlined into the
page, so it renders with no network access, including over LAN and tunnels.

- `gate.css`: the page stylesheet. Its colour tokens mirror
  `apps/desktop/src/style.css`; keep them in step when the GUI palette changes.
- `fonts/*.woff2.b64`: base64 WOFF2 subsets of the GUI's faces, from its
  `@fontsource-variable` packages. Schibsted Grotesk and JetBrains Mono are
  under the SIL Open Font License (licences alongside).

Regenerate with fontTools (`pip install fonttools brotli`), from the repo root:

```sh
F=apps/desktop/node_modules/@fontsource-variable
pyftsubset $F/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2 \
  --unicodes="U+0020-007E,U+00B7,U+2014,U+2019,U+2026" \
  --layout-features=kern --flavor=woff2 --output-file=schibsted-grotesk.woff2
pyftsubset $F/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2 \
  --unicodes="U+0020-007E" --layout-features= --flavor=woff2 --output-file=jetbrains-mono.woff2
for f in schibsted-grotesk jetbrains-mono; do
  base64 -i $f.woff2 | tr -d '\n' > crates/cipi-proxy/assets/gate/fonts/$f.woff2.b64
done
```
