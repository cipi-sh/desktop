// Just enough Markdown for release notes (CHANGELOG.md sections).

import { escape } from './html.js';

/**
 * Release notes (the version's section of CHANGELOG.md) as HTML: headings,
 * bullets, **bold** and `code`; everything else escaped.
 */
export function notesHtml(markdown) {
  const inline = (text) =>
    escape(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/&#96;(.+?)&#96;/g, '<code>$1</code>');
  // Blocks first: hard-wrapped lines join the paragraph or the bullet they continue.
  const blocks = [];
  for (const raw of String(markdown || '').split('\n')) {
    const line = raw.trim();
    const bullet = raw.match(/^(\s*)[-*]\s+(.*)$/);
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    const last = blocks[blocks.length - 1];
    if (heading) blocks.push({ type: 'h', text: heading[1] });
    else if (bullet) blocks.push({ type: 'li', text: bullet[2], depth: bullet[1].length > 0 ? 1 : 0 });
    else if (line === '') blocks.push({ type: 'gap' });
    else if (last && (last.type === 'p' || last.type === 'li')) last.text += ' ' + line;
    else blocks.push({ type: 'p', text: line });
  }
  const out = [];
  let list = false;
  for (const b of blocks) {
    if (b.type === 'li') {
      if (!list) out.push('<ul>');
      list = true;
      out.push(`<li${b.depth ? ' class="sub"' : ''}>${inline(b.text)}</li>`);
      continue;
    }
    if (b.type === 'gap') continue;
    if (list) out.push('</ul>');
    list = false;
    out.push(b.type === 'h' ? `<p class="update-notes-heading">${inline(b.text)}</p>` : `<p>${inline(b.text)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}
