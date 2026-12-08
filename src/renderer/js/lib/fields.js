// Forms drawn from field definitions — the Field of cipi/connectors (name,
// label, type, required, secret, default, help, placeholder, options) — and
// read back as values. Used by the Integrations and Infrastructure pages.

import { html } from './html.js';

/** One field. `values` holds what is typed; `options` the options asked for. */
export function field(f, values, { prefix = 'form', options = null, keepsSecret = false } = {}) {
  const id = `${prefix}-${f.name}`;
  const value = values[f.name] ?? (f.default ?? '');
  const opts = options || f.options || {};
  const model = `${prefix}.${f.name}`;
  const required = f.required && !(keepsSecret && f.secret);
  const label = html`<label for="${id}">${f.label}${required ? html` <span class="text-danger">*</span>` : ''}</label>`;
  const help = f.help ? html`<p class="field-hint">${f.help}</p>` : '';
  const placeholder = keepsSecret && f.secret ? 'Leave empty to keep the saved one' : f.placeholder || '';
  let input;
  switch (f.type) {
    case 'textarea':
      input = html`<textarea id="${id}" class="font-mono" rows="4" data-model="${model}" placeholder="${placeholder}">${value}</textarea>`;
      break;
    case 'checkbox':
      return html`<div class="field"><label class="check"><input id="${id}" type="checkbox" data-model="${model}" ${value === true || value === '1' || value === 1 ? 'checked' : ''}> ${f.label}</label>${help}</div>`;
    case 'select':
      input = html`<select id="${id}" data-model="${model}">
        ${required ? '' : html`<option value="">—</option>`}
        ${Object.entries(opts).map(([k, v]) => html`<option value="${k}" ${String(value) === String(k) ? 'selected' : ''}>${v}</option>`)}
      </select>`;
      break;
    case 'multiselect':
      input = html`<select id="${id}" multiple size="${Math.min(6, Object.keys(opts).length || 3)}" data-model="${model}">
        ${Object.entries(opts).map(([k, v]) => html`<option value="${k}" ${Array.isArray(value) && value.map(String).includes(String(k)) ? 'selected' : ''}>${v}</option>`)}
      </select>`;
      break;
    case 'suggest':
      input = html`<input id="${id}" list="${id}-list" data-model="${model}" value="${value}" placeholder="${placeholder}">
        <datalist id="${id}-list">${Object.entries(opts).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</datalist>`;
      break;
    case 'number':
      input = html`<input id="${id}" type="number" data-model="${model}" value="${value}" placeholder="${placeholder}">`;
      break;
    case 'password':
      input = html`<input id="${id}" type="password" class="font-mono" autocomplete="off" data-model="${model}" value="" placeholder="${placeholder}">`;
      break;
    default:
      input = html`<input id="${id}" type="text" data-model="${model}" value="${value}" placeholder="${placeholder}" ${f.secret ? 'autocomplete="off"' : ''}>`;
  }
  return html`<div class="field">${label}${input}${help}</div>`;
}

/** The values of a form, from the elements of a root (multiselects included). */
export function readValues(root, prefix, fields) {
  const out = {};
  for (const f of fields) {
    const el = root.querySelector(`#${CSS.escape(prefix + '-' + f.name)}`);
    if (!el) continue;
    if (f.type === 'checkbox') out[f.name] = el.checked;
    else if (f.type === 'multiselect') out[f.name] = [...el.selectedOptions].map((o) => o.value);
    else if (f.type === 'number') out[f.name] = el.value === '' ? null : Number(el.value);
    else out[f.name] = el.value;
  }
  return out;
}

/** A provider's colour name (green, red, amber, zinc…) as one of the badge classes. */
export function badgeClass(color) {
  const c = String(color || '');
  if (/green|emerald|lime|teal/.test(c)) return 'badge-green';
  if (/red|rose|pink/.test(c)) return 'badge-red';
  if (/amber|yellow|orange/.test(c)) return 'badge-amber';
  if (/blue|sky|indigo|cyan|violet|purple/.test(c)) return 'badge-blue';
  if (/zinc|gray|slate|neutral|stone/.test(c)) return 'badge-gray';
  return 'badge-neutral';
}

/** Anything a provider answers (an overview, the data of an outcome), readable. */
export function dataView(value, depth = 0) {
  if (value === null || value === undefined || value === '') return html`<span class="text-subtle">—</span>`;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value !== 'object') {
    const s = String(value);
    return s.includes('\n') ? html`<pre class="code-block">${s}</pre>` : html`<span class="${depth ? '' : 'font-mono'}">${s}</span>`;
  }
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i + 1), v]) : Object.entries(value);
  if (!entries.length) return html`<span class="text-subtle">—</span>`;
  if (Array.isArray(value) && value.every((v) => v === null || typeof v !== 'object')) return value.join(', ');
  return html`<dl class="${depth ? 'kv kv-nested' : 'kv'}">${entries.map(([k, v]) => html`<dt>${k}</dt><dd>${dataView(v, depth + 1)}</dd>`)}</dl>`;
}
