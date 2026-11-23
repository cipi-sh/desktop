// The GUI's Blade components, as template functions — and toasts, confirm
// dialogs and the clipboard.

import { html, raw, cls } from './lib/html.js';
import { ICONS } from './lib/icon-paths.js';
import { terminalLineClass } from './lib/cipi.js';
import { invoke, bridge } from './bridge.js';

export function icon(name, className = 'h-4 w-4', stroke = '1.5') {
  const paths = ICONS[name] || ICONS.info;
  const list = Array.isArray(paths) ? paths : [paths];
  return raw(
    `<svg class="${className}" fill="none" viewBox="0 0 24 24" stroke-width="${stroke}" stroke="currentColor" aria-hidden="true">` +
      list.map((d) => `<path stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`).join('') +
      '</svg>',
  );
}

export function logo(large = false) {
  return raw(
    `<span class="logo-mark ${large ? 'logo-mark-lg' : ''}"><svg class="logo-icon" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
      '<rect x="2" y="2" width="28" height="28" fill="currentColor"/><rect class="logo-icon-signal" x="34" y="2" width="28" height="28"/>' +
      '<rect x="2" y="34" width="28" height="28" fill="currentColor"/><rect x="34" y="34" width="28" height="28" fill="currentColor"/>' +
      '<path d="M40 9 L47 16 L40 23" fill="none" stroke="#14171e" stroke-width="4" stroke-linecap="square"/><rect x="49" y="20" width="8" height="4" fill="#14171e"/></svg></span>',
  );
}

export function alert(type, body, title = null, extra = '') {
  const variant = { warning: 'warn', error: 'danger' }[type] || type;
  const ic = { success: 'check-circle', warn: 'warning', danger: 'x-circle' }[variant] || 'info';
  return html`<div class="alert alert-${variant} ${extra}" role="${['danger', 'warn'].includes(variant) ? 'alert' : 'status'}">
    ${icon(ic, 'shrink-0')}
    <div class="min-w-0 flex-1">${title ? html`<p class="alert-title">${title}</p>` : ''}<div>${body}</div></div>
  </div>`;
}

export function empty(iconName, title, body = '', actions = '') {
  return html`<div class="empty-state">
    <div class="empty-state-icon">${icon(iconName)}</div>
    <h3>${title}</h3>
    ${body ? html`<p>${body}</p>` : ''}
    ${actions ? html`<div class="btn-group justify-center mt-3">${actions}</div>` : ''}
  </div>`;
}

export function pageHeader({ title, subtitle = '', eyebrow = '', actions = '' }) {
  return html`<div class="page-header">
    <div class="min-w-0">
      ${eyebrow ? html`<div class="page-eyebrow">${eyebrow}</div>` : ''}
      <h1 class="page-title">${title}</h1>
      ${subtitle ? html`<div class="page-subtitle">${subtitle}</div>` : ''}
    </div>
    ${actions ? html`<div class="page-actions">${actions}</div>` : ''}
  </div>`;
}

export function fieldError(errors, key) {
  const message = errors && errors[key];
  return message ? html`<p class="field-error">${message}</p>` : '';
}

export function skeleton(widthClass = 'w-full', heightClass = 'h-4', extra = '') {
  return html`<div class="skeleton ${heightClass} ${widthClass} ${extra}"></div>`;
}

export function spinner(size = '0.75rem') {
  return raw(`<span class="spinner" style="width:${size};height:${size};border-width:1.5px"></span>`);
}

export function dot(kind, small = true) {
  return raw(`<span class="dot ${kind}" ${small ? 'style="width:.4rem;height:.4rem;box-shadow:none"' : ''}></span>`);
}

/** A copy button: data-copy holds the value, the shell does the rest. */
export function copyButton(value, label = 'Copy') {
  return html`<button type="button" class="copy-btn" data-copy="${value}" title="${label}">${icon('copy')} <span>${label}</span></button>`;
}

/** Click-to-copy inline value (IPs). */
export function copyable(value, label = 'Copy', extra = '') {
  return html`<button type="button" class="copyable ${extra}" data-copy="${value}" title="${label}"><span class="copyable-text">${value}</span>${icon('copy')}</button>`;
}

export function secret(label, value, masked = false) {
  return html`<div class="secret-row">
    <span class="secret-label">${label}</span>
    <span class="secret-value" ${masked ? raw('data-masked') : ''} data-secret="${masked ? value : ''}">${masked ? '••••••••••••••••' : value}</span>
    <span class="flex items-center gap-1">
      ${masked ? html`<button type="button" class="copy-btn" data-reveal title="Reveal">${icon('eye')}</button>` : ''}
      ${copyButton(value)}
    </span>
  </div>`;
}

/**
 * The terminal partial. lines: list of strings. opts: title, subtitle, tall,
 * autoScroll (default true), stripPrompt (copy without "$ ").
 */
export function terminal(lines, opts = {}) {
  const list = Array.isArray(lines) ? lines : [];
  const text = list.join('\n');
  const copy = opts.stripPrompt ? list.map((l) => l.replace(/^\$ /, '')).join('\n') : text;
  const md = '```text\n' + copy + (copy !== '' ? '\n' : '') + '```';
  const title = opts.title || 'output';
  return html`<div class="terminal">
    <div class="terminal-header">
      <span class="terminal-dot" style="background:#ff5f57;"></span>
      <span class="terminal-dot" style="background:#febc2e;"></span>
      <span class="terminal-dot" style="background:#28c840;"></span>
      <span class="terminal-title" title="${title}">${title}</span>
      <div class="terminal-header-actions">
        ${opts.subtitle ? html`<span>${opts.subtitle}</span>` : ''}
        ${text !== '' ? html`<button type="button" class="terminal-copy-btn" data-copy="${copy}" data-copied-label="Copied">Copy</button>
        <button type="button" class="terminal-copy-btn" data-copy="${md}" title="Copy as a Markdown code block">MD</button>` : ''}
      </div>
    </div>
    <div class="terminal-body ${opts.tall ? 'tall' : ''}" ${opts.autoScroll === false ? '' : raw('data-autoscroll')}>
      ${list.length
        ? list.map((line) => html`<div class="terminal-line ${terminalLineClass(line)}">${line === '' ? ' ' : line}</div>`)
        : html`<div class="terminal-line dim">${opts.empty || 'No output.'}</div>`}
    </div>
  </div>`;
}

export function modal({ title, subtitle = '', body, footer = '', size = '', close = 'closeModal', form = null, persistent = false }) {
  const inner = html`
    <div class="modal-header">
      <div class="min-w-0">
        <h2 class="modal-title">${title}</h2>
        ${subtitle ? html`<p class="text-xs text-muted mt-0.5">${subtitle}</p>` : ''}
      </div>
      <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="${close}" aria-label="Close">${icon('x')}</button>
    </div>
    ${body}
    ${footer ? html`<div class="modal-footer">${footer}</div>` : ''}`;
  return html`<div class="modal-overlay" role="dialog" aria-modal="true" data-modal-close="${persistent ? '' : close}" data-escape="${close}">
    <div class="modal-content ${size === 'lg' ? 'modal-lg' : ''}">
      ${form ? html`<form data-submit="${form}" novalidate>${inner}</form>` : inner}
    </div>
  </div>`;
}

export function progress(percent, extra = '') {
  const p = percent === null || percent === undefined ? 0 : Math.max(0, Math.min(100, percent));
  const c = percent === null || percent === undefined ? '' : percent >= 90 ? 'is-danger' : percent >= 75 ? 'is-warn' : '';
  return html`<div class="progress-bar ${extra}"><div class="progress-fill ${c}" style="width: ${p}%"></div></div>`;
}

export function segmented(items, active, action, label = '') {
  return html`<div class="segmented" role="tablist" aria-label="${label}">
    ${items.map((item) => html`<button type="button" role="tab" aria-selected="${item.value === active ? 'true' : 'false'}" class="${cls('segmented-item', { active: item.value === active })}" data-action="${action}" data-arg="${item.value}" title="${item.title || ''}">${item.prefix || ''}${item.label}${item.count !== undefined ? html`<span class="count">${item.count}</span>` : ''}</button>`)}
  </div>`;
}

export function tabs(list, active, action = 'setTab', counts = {}) {
  return html`<nav class="tabs" aria-label="Sections">
    ${Object.entries(list).map(([key, label]) => html`<button type="button" class="${cls('tab-btn', { active: key === active })}" data-action="${action}" data-arg="${key}">${label}${counts[key] ? html`<span class="count">${counts[key]}</span>` : ''}</button>`)}
  </nav>`;
}

export const envBadge = (env, extra = '') => html`<span class="badge ${env === 'production' ? 'badge-gray' : 'badge-env'} ${extra}" title="Environment">${env}</span>`;

// ── Toasts ────────────────────────────────────────────────────────────

export function toast(type, message) {
  const stack = document.getElementById('toasts');
  if (!stack || !message) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const ic = type === 'success' ? 'check-circle' : type === 'error' ? 'x-circle' : 'info';
  el.innerHTML = String(html`${icon(ic)}<span class="flex-1 break-words selectable">${message}</span><button type="button" class="toast-close" aria-label="Dismiss">${icon('x')}</button>`);
  el.querySelector('.toast-close').addEventListener('click', () => el.remove());
  stack.appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 8000 : 4500);
}

export const notify = {
  success: (m) => toast('success', m),
  error: (m) => toast('error', m),
  info: (m) => toast('info', m),
};

// ── Confirm (a native sheet in the app, a styled dialog in the browser) ──

export async function confirmDialog(message, { label = 'Continue', danger = false, detail = '' } = {}) {
  if (!bridge.preview) {
    try {
      return await invoke('dialog:confirm', { message, detail, label, danger });
    } catch {
      // fall through to the in-page dialog
    }
  }
  return new Promise((resolve) => {
    const root = document.getElementById('confirm-root');
    root.innerHTML = String(html`<div class="modal-overlay confirm-overlay" role="alertdialog" aria-modal="true">
      <div class="modal-content confirm-dialog">
        <div class="modal-body"><p class="modal-title">${danger ? 'Are you sure?' : 'Please confirm'}</p><p class="confirm-text">${message}</p>${detail ? html`<p class="confirm-text">${detail}</p>` : ''}</div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-answer="0">Cancel</button>
          <button type="button" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-answer="1">${label}</button>
        </div>
      </div></div>`);
    const done = (value) => {
      root.innerHTML = '';
      document.removeEventListener('keydown', onKey, true);
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); done(false); }
      if (e.key === 'Enter') { e.stopPropagation(); done(true); }
    };
    document.addEventListener('keydown', onKey, true);
    root.querySelectorAll('[data-answer]').forEach((b) => b.addEventListener('click', () => done(b.dataset.answer === '1')));
    root.querySelector('[data-answer="1"]').focus();
  });
}

export async function copyText(text) {
  try {
    if (!bridge.preview) await invoke('clipboard:write', { text });
    else await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
