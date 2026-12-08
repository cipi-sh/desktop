// The updater: what release.yml publishes (latest.json, notes) and how the
// window shows the notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { notesFor, manifest } from '../scripts/update-manifest.mjs';
import { notesHtml } from '../src/renderer/js/lib/markdown.js';

const changelog = `# Changelog

## [Unreleased]

- next

## [2.1.0] — 2027-01-10

### Added

- **Updates**: Cipi updates itself

## [2.0.0] — 2026-12-08

- Tauri

[2.1.0]: https://github.com/cipi-sh/desktop/releases/tag/v2.1.0
`;

test('the notes of a version are its section of the changelog', () => {
  assert.equal(notesFor(changelog, '2.1.0'), '### Added\n\n- **Updates**: Cipi updates itself');
  assert.equal(notesFor(changelog, '2.0.0'), '- Tauri');
  assert.equal(notesFor(changelog, '3.0.0'), null);
});

test('CHANGELOG.md has the notes of the version in package.json', () => {
  const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const notes = notesFor(fs.readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), version);
  assert.ok(notes && notes.length > 50, `no notes for ${version}`);
});

test('latest.json is what Tauri’s updater reads', () => {
  const m = manifest({
    version: '2.1.0',
    notes: 'x',
    signature: 'c2lnbmF0dXJl\n',
    url: 'https://github.com/cipi-sh/desktop/releases/download/v2.1.0/Cipi_2.1.0_aarch64.app.tar.gz',
    date: '2027-01-10T09:30:00.123Z',
  });
  assert.deepEqual(m, {
    version: '2.1.0',
    notes: 'x',
    pub_date: '2027-01-10T09:30:00Z',
    platforms: { 'darwin-aarch64': { signature: 'c2lnbmF0dXJl', url: 'https://github.com/cipi-sh/desktop/releases/download/v2.1.0/Cipi_2.1.0_aarch64.app.tar.gz' } },
  });
  assert.throws(() => manifest({ version: 'v2.1', notes: '', signature: 's', url: 'https://x' }), /Not a version/);
  assert.throws(() => manifest({ version: '2.1.0', notes: '', signature: ' ', url: 'https://x' }), /no signature/);
  assert.throws(() => manifest({ version: '2.1.0', notes: '', signature: 's', url: 'http://x' }), /https/);
});

test('release notes are shown escaped, with headings, bullets, bold and code', () => {
  const out = notesHtml('### Added\n\n- **Local**: sites on `.test`\n- <script>x</script>\n\nPlain line');
  assert.equal(
    out,
    '<p class="update-notes-heading">Added</p><ul><li><strong>Local</strong>: sites on <code>.test</code></li><li>&lt;script&gt;x&lt;/script&gt;</li></ul><p>Plain line</p>',
  );
});

test('hard-wrapped notes join their paragraph or bullet', () => {
  const out = notesHtml('A paragraph\nthat goes on.\n\n- A bullet\n  that goes on, with `<code>`\n  - nested\n\n### Fixed\n- one');
  assert.equal(
    out,
    '<p>A paragraph that goes on.</p><ul><li>A bullet that goes on, with <code>&lt;code&gt;</code></li><li class="sub">nested</li></ul><p class="update-notes-heading">Fixed</p><ul><li>one</li></ul>',
  );
});
