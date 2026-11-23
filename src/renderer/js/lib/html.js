// A tiny HTML templating layer: html`…` escapes every interpolated value
// unless it is itself html`…` (or raw()). Arrays are joined; null, undefined
// and false render nothing.

export class SafeHtml {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

export function escape(value) {
  return String(value).replace(/[&<>"'`]/g, (c) => ESCAPES[c]);
}

function render(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');
  return escape(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new SafeHtml(out);
}

export function raw(value) {
  return new SafeHtml(String(value ?? ''));
}

/** class="…" from a map or a list: cls('btn', { active: on }) */
export function cls(...parts) {
  const out = [];
  for (const part of parts) {
    if (!part) continue;
    if (typeof part === 'string') out.push(part);
    else if (typeof part === 'object') for (const [k, v] of Object.entries(part)) if (v) out.push(k);
  }
  return out.join(' ');
}

/** A JSON value for a data-args attribute (escaped by html``). */
export function args(...list) {
  return JSON.stringify(list);
}

/** selected / checked / disabled attributes */
export const attr = {
  selected: (on) => (on ? raw(' selected') : ''),
  checked: (on) => (on ? raw(' checked') : ''),
  disabled: (on) => (on ? raw(' disabled') : ''),
};
