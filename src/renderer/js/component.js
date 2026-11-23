// A minimal component: state + view() → HTML, re-rendered on setState.
// What Livewire does for the GUI, in a few lines:
//
//   data-action="method" [data-arg="x" | data-args='["x",1]'] [data-confirm="…"]
//   <form data-submit="method">            submit → this.method()
//   <input data-model="form.name">         keeps this.state.form.name in sync (no re-render)
//   <select data-model="x" data-live>      … and re-renders after the change
//   data-change="method"                   change → this.method(value, element)
//   data-keep="key"                        keeps scroll position and <details> open state across renders
//
// A method that returns a promise turns its button into a spinner until it settles.

import { confirmDialog, copyText, notify } from './ui.js';

let componentSeq = 0;

/** Components by id — the shell finds the owner of a modal through it (Escape). */
export const registry = new Map();

export class Component {
  constructor(app) {
    this.app = app;
    this.state = {};
    this.root = null;
    this.disposed = false;
    this.timers = new Set();
    this.children = {};
    this.cid = 'c' + ++componentSeq;
    this.renderQueued = false;
  }

  /** Attach to an element (the page's main, or a placeholder for a child). */
  attach(el) {
    if (this.root === el) return this.render();
    this.root = el;
    el.dataset.component = this.cid;
    registry.set(this.cid, this);
    for (const type of ['click', 'submit', 'input', 'change']) el.addEventListener(type, (e) => this.handle(e));
    this.render();
  }

  setState(patch) {
    if (this.disposed) return;
    Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch);
    this.queueRender();
  }

  queueRender() {
    if (this.renderQueued || this.disposed) return;
    this.renderQueued = true;
    queueMicrotask(() => {
      this.renderQueued = false;
      this.render();
    });
  }

  view() {
    return '';
  }

  render() {
    if (this.disposed || !this.root) return;
    const kept = this.captureKept();
    const focus = this.captureFocus();
    this.root.innerHTML = String(this.view());
    this.restoreKept(kept);
    for (const el of this.root.querySelectorAll('[data-autoscroll]')) {
      if (!el.closest('[data-keep]') || !kept.has(el.closest('[data-keep]').dataset.keep)) el.scrollTop = el.scrollHeight;
    }
    this.restoreFocus(focus);
    // autofocus works once per appearance of the field (a dialog opening), not on every render.
    this.autofocused = this.autofocused || new Set();
    const present = new Set();
    for (const el of this.root.querySelectorAll('[autofocus][id]')) {
      present.add(el.id);
      if (!this.autofocused.has(el.id)) {
        el.focus({ preventScroll: true });
        this.autofocused.add(el.id);
      }
    }
    for (const id of this.autofocused) if (!present.has(id)) this.autofocused.delete(id);
    for (const [key, child] of Object.entries(this.children)) {
      const host = this.root.querySelector(`[data-child="${key}"]`);
      if (host && child) {
        child.root = null;
        child.attach(host);
      }
    }
    if (this.afterRender) this.afterRender();
  }

  captureKept() {
    const kept = new Map();
    for (const el of this.root.querySelectorAll('[data-keep]')) {
      kept.set(el.dataset.keep, { scroll: el.scrollTop, open: el.tagName === 'DETAILS' ? el.open : undefined });
    }
    return kept;
  }

  restoreKept(kept) {
    for (const el of this.root.querySelectorAll('[data-keep]')) {
      const k = kept.get(el.dataset.keep);
      if (!k) continue;
      if (k.open !== undefined) el.open = k.open;
      el.scrollTop = k.scroll;
    }
  }

  captureFocus() {
    const a = document.activeElement;
    if (!a || !this.root.contains(a) || a === this.root) return null;
    let selector = null;
    if (a.id) selector = '#' + CSS.escape(a.id);
    else if (a.dataset.model) selector = `[data-model="${CSS.escape(a.dataset.model)}"]`;
    if (!selector) return null;
    let start = null;
    let end = null;
    try {
      start = a.selectionStart;
      end = a.selectionEnd;
    } catch {
      // not a text field
    }
    return { selector, start, end };
  }

  restoreFocus(focus) {
    if (!focus) return;
    const el = this.root.querySelector(focus.selector);
    if (!el) return;
    el.focus({ preventScroll: true });
    try {
      if (focus.start !== null && typeof el.setSelectionRange === 'function') el.setSelectionRange(focus.start, focus.end);
    } catch {
      // number and email inputs have no selection
    }
  }

  // ── Events ──────────────────────────────────────────────────────────

  owns(el) {
    const owner = el.closest('[data-component]');
    return owner === this.root;
  }

  async handle(e) {
    const target = e.target;
    if (!(target instanceof Element) || !this.owns(target)) return;

    if (e.type === 'input' || e.type === 'change') {
      const el = target.closest('[data-model]');
      if (el && this.owns(el)) {
        const value = el.type === 'checkbox' ? el.checked : el.type === 'radio' ? (el.checked ? el.value : undefined) : el.value;
        if (value !== undefined) {
          setPath(this.state, el.dataset.model, value);
          if (this.onModel) this.onModel(el.dataset.model, value);
          if (el.hasAttribute('data-live') && (e.type === 'change' || el.dataset.live === 'input')) this.queueRender();
        }
      }
      if (e.type === 'change') {
        const ch = target.closest('[data-change]');
        if (ch && this.owns(ch)) this.invoke(ch.dataset.change, [ch.type === 'checkbox' ? ch.checked : ch.value, ch], ch);
      }
      return;
    }

    if (e.type === 'submit') {
      const form = target.closest('form[data-submit]');
      if (!form) return;
      e.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      this.invoke(form.dataset.submit, parseArgs(form), button);
      return;
    }

    // click
    const overlay = target.closest('[data-modal-close]');
    if (overlay && target === overlay && overlay.dataset.modalClose) {
      this.invoke(overlay.dataset.modalClose, []);
      return;
    }

    const copy = target.closest('[data-copy]');
    if (copy) {
      e.preventDefault();
      const ok = await copyText(copy.dataset.copy);
      flash(copy, ok);
      return;
    }

    const reveal = target.closest('[data-reveal]');
    if (reveal) {
      const value = reveal.closest('.secret-row')?.querySelector('[data-masked]');
      if (value) {
        const shown = value.dataset.shown === '1';
        value.textContent = shown ? '••••••••••••••••' : value.dataset.secret;
        value.dataset.shown = shown ? '0' : '1';
      }
      return;
    }

    const action = target.closest('[data-action]');
    if (!action || !this.owns(action) || action.disabled) return;
    e.preventDefault();
    if (action.dataset.confirm) {
      const ok = await confirmDialog(action.dataset.confirm, {
        label: action.dataset.confirmLabel || (action.hasAttribute('data-confirm-danger') ? 'Remove' : 'Continue'),
        danger: action.hasAttribute('data-confirm-danger') || action.classList.contains('danger') || action.classList.contains('btn-danger'),
      });
      if (!ok) return;
    }
    // Menus close once something in them is chosen.
    const menu = action.closest('.dropdown-menu');
    if (menu) menu.hidden = true;
    this.invoke(action.dataset.action, parseArgs(action), action);
  }

  async invoke(method, args, el = null) {
    const fn = this[method];
    if (typeof fn !== 'function') {
      console.warn(`No method ${method} on ${this.constructor.name}`);
      return;
    }
    let result;
    try {
      result = fn.apply(this, args);
    } catch (err) {
      console.error(err);
      notify.error(err.message || String(err));
      return;
    }
    if (result && typeof result.then === 'function') {
      const busy = el && (el.tagName === 'BUTTON' || el.classList.contains('btn'));
      let timer = null;
      if (busy) {
        el.setAttribute('aria-busy', 'true');
        timer = setTimeout(() => el.isConnected && el.setAttribute('data-busy', ''), 150);
      }
      try {
        await result;
      } catch (err) {
        console.error(err);
        notify.error(err.message || String(err));
      } finally {
        clearTimeout(timer);
        if (busy && el.isConnected) {
          el.removeAttribute('data-busy');
          el.removeAttribute('aria-busy');
        }
      }
    }
  }

  // ── Timers that end with the component ─────────────────────────────

  after(ms, fn) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(t);
    return t;
  }

  every(ms, fn) {
    const t = setInterval(() => {
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(t);
    return t;
  }

  clear(t) {
    if (!t) return;
    clearTimeout(t);
    clearInterval(t);
    this.timers.delete(t);
  }

  destroy() {
    this.disposed = true;
    registry.delete(this.cid);
    for (const t of this.timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    this.timers.clear();
    for (const child of Object.values(this.children)) child && child.destroy();
    if (this.onDestroy) this.onDestroy();
  }
}

function parseArgs(el) {
  if (el.dataset.args) {
    try {
      const list = JSON.parse(el.dataset.args);
      return Array.isArray(list) ? list : [list];
    } catch {
      return [];
    }
  }
  if (el.dataset.arg !== undefined) return [el.dataset.arg];
  return [];
}

export function setPath(obj, path, value) {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (cur[k] === null || typeof cur[k] !== 'object') cur[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}

function flash(el, ok) {
  const label = el.querySelector('span') || el;
  if (el.classList.contains('copyable')) {
    el.classList.add('copied');
    setTimeout(() => el.classList.remove('copied'), 1200);
    notify.success('Copied to the clipboard.');
    return;
  }
  const before = label.textContent;
  label.textContent = ok ? 'Copied' : 'Copy failed';
  setTimeout(() => {
    if (label.isConnected) label.textContent = before;
  }, 1400);
}
