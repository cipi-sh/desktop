import { Component } from '../component.js';
import { html, cls } from '../lib/html.js';
import { invoke, openExternal } from '../bridge.js';
import { icon, pageHeader, alert, modal, notify, confirmDialog, tabs, empty, copyButton } from '../ui.js';
import { field, readValues, badgeClass, dataView } from '../lib/fields.js';
import { connectorCall } from './integrations.js';

/**
 * A provider's page — Cloudflare zones and records, Hetzner servers, a
 * Johnny bucket, Hackly findings… — drawn from the connector's own
 * description: its sections (tabs, child tabs opened from a row), their
 * columns, row actions and toolbar forms. What the provider answers is
 * shown as cipi/gui shows it.
 */
export class InfrastructurePage extends Component {
  constructor(app, params, query) {
    super(app);
    this.connector = params.connector;
    this.state = {
      loading: true,
      error: null,
      def: null,
      accounts: [],
      accountId: params.account || '',
      sections: [],
      tab: query.tab || '',
      scope: {},
      scopeLabel: '',
      filters: {},
      listing: null,
      listError: null,
      busy: false,
      form: null,
      formOptions: {},
      outcome: null,
      search: '',
    };
  }

  title() {
    return this.state.def ? this.state.def.label : 'Infrastructure';
  }

  async init() {
    try {
      const [catalog, accounts, sections] = await Promise.all([
        connectorCall('connectors:catalog'),
        invoke('connectors:accounts'),
        connectorCall('connectors:sections', { connector: this.connector }),
      ]);
      const def = (catalog || []).find((c) => c.key === this.connector);
      const mine = (accounts || []).filter((a) => a.connector === this.connector);
      const accountId = mine.some((a) => a.id === this.state.accountId) ? this.state.accountId : mine[0]?.id || '';
      const top = (sections || []).filter((s) => !s.parent);
      const tab = (sections || []).some((s) => s.key === this.state.tab && !s.parent) ? this.state.tab : top[0]?.key || '';
      this.setState({ loading: false, def, accounts: mine, accountId, sections: sections || [], tab });
      document.title = (def ? def.label : 'Infrastructure') + ' — Cipi';
      if (accountId && tab) await this.load();
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  }

  refresh() {
    return this.load();
  }

  section() {
    return this.state.sections.find((s) => s.key === this.state.tab);
  }

  context() {
    return { ...this.state.filters, ...this.state.scope };
  }

  call(method, params) {
    return connectorCall('connectors:call', { method, account: this.state.accountId, params });
  }

  async load() {
    const section = this.section();
    if (!section) return;
    this.setState({ busy: true, listError: null });
    try {
      const listing = await this.call('list', { section: section.key, context: this.context() });
      this.setState({ listing, busy: false });
    } catch (e) {
      this.setState({ listing: null, listError: e.message, busy: false });
    }
  }

  setTab(key) {
    const defaults = {};
    for (const f of (this.state.sections.find((s) => s.key === key) || {}).filters || []) if (f.default !== null && f.default !== undefined) defaults[f.name] = f.default;
    this.setState({ tab: key, scope: {}, scopeLabel: '', filters: defaults, listing: null, search: '' });
    this.app.setQuery({ tab: key });
    return this.load();
  }

  setAccount(id) {
    this.setState({ accountId: id, listing: null });
    return this.load();
  }

  backToParent() {
    const parent = this.section()?.parent;
    if (parent) return this.setTab(parent);
  }

  applyFilters() {
    const section = this.section();
    this.setState({ filters: readValues(this.root, 'filter', section.filters || []) });
    return this.load();
  }

  onSearch(value) {
    this.setState({ search: String(value || '') });
  }

  // ── Actions ────────────────────────────────────────────────────────

  findAction(key, toolbar) {
    const section = this.section();
    return (toolbar ? section.toolbar : section.actions).find((a) => a.key === key);
  }

  async rowAction(argsJson) {
    const { key, index } = JSON.parse(argsJson);
    const row = this.state.listing.rows[index];
    const action = this.findAction(key, false);
    if (!action) return;
    if (action.opens) {
      const res = await this.call('run', { section: this.state.tab, action: key, row: row.row, context: this.context() });
      const label = Object.values(row.cells)[0]?.text || '';
      this.setState({ tab: res.opens, scope: Object.fromEntries(Object.entries(res.scope || {}).map(([k, v]) => [k, String(v)])), scopeLabel: label, filters: {}, listing: null, search: '' });
      return this.load();
    }
    if (action.fields.length) return this.openForm(action, false, row.row);
    if ((action.confirm || action.danger) && !(await confirmDialog(action.confirm || `${action.label}?`, { label: action.label, danger: action.danger }))) return;
    return this.run(action, false, row.row, {});
  }

  toolbarAction(key) {
    const action = this.findAction(key, true);
    if (!action) return;
    if (action.fields.length) return this.openForm(action, true, null);
    return this.run(action, true, null, {});
  }

  async openForm(action, toolbar, row) {
    const values = {};
    for (const f of action.fields) if (f.default !== null && f.default !== undefined) values[f.name] = f.default;
    this.setState({ form: { action, toolbar, row, values, error: null }, formOptions: {} });
    // Options a provider makes (regions, sizes, zones) are asked for once the form is open.
    for (const f of action.fields.filter((x) => x.dynamic_options)) {
      this.call('options', { section: this.state.tab, action: action.key, toolbar, field: f.name, context: this.context() })
        .then((opts) => this.setState({ formOptions: { ...this.state.formOptions, [f.name]: opts || {} } }))
        .catch(() => {});
    }
  }

  closeForm() {
    this.setState({ form: null });
  }

  submitForm() {
    const f = this.state.form;
    const input = readValues(this.root, 'act', f.action.fields);
    return this.run(f.action, f.toolbar, f.row, input);
  }

  async run(action, toolbar, row, input) {
    try {
      const outcome = await this.call('run', { section: this.state.tab, action: action.key, toolbar, row, input, context: this.context() });
      this.setState({ form: null });
      this.show(outcome);
      await this.load();
    } catch (e) {
      if (this.state.form) this.setState({ form: { ...this.state.form, values: { ...this.state.form.values, ...input }, error: e.message } });
      else notify.error(e.message);
    }
  }

  show(outcome) {
    if (!outcome) return;
    if (outcome.data !== null && outcome.data !== undefined) this.setState({ outcome });
    else notify.success(outcome.message || 'Done.');
    if (outcome.poll) this.poll(outcome.poll);
  }

  poll(token) {
    const timer = this.every(3000, async () => {
      try {
        const next = await this.call('poll', { token });
        if (!next.poll) {
          this.clear(timer);
          this.show({ ...next, poll: null });
          this.load();
        }
      } catch (e) {
        this.clear(timer);
        notify.error(e.message);
      }
    });
  }

  closeOutcome() {
    this.setState({ outcome: null });
  }

  open(url) {
    openExternal(url);
  }

  // ── View ───────────────────────────────────────────────────────────

  view() {
    const s = this.state;
    const def = s.def;
    if (s.loading) return html`<div class="card card-body text-sm text-muted">Loading…</div>`;
    if (s.error) return alert('danger', s.error, 'This provider cannot be opened');
    if (!s.accounts.length) {
      return html`${pageHeader({ eyebrow: 'Infrastructure', title: def ? def.label : this.connector })}
        ${empty('puzzle', 'No account yet', 'Add one under Connections → Integrations.', html`<a href="#/integrations" class="btn btn-primary btn-sm">Integrations</a>`)}`;
    }
    const top = s.sections.filter((x) => !x.parent);
    const section = this.section();
    return html`
      ${pageHeader({
        eyebrow: 'Infrastructure',
        title: def.label,
        subtitle: def.description,
        actions: s.accounts.length > 1
          ? html`<select aria-label="Account" data-change="setAccount">${s.accounts.map((a) => html`<option value="${a.id}" ${a.id === s.accountId ? 'selected' : ''}>${a.name}</option>`)}</select>`
          : html`<span class="badge badge-neutral">${s.accounts[0].name}</span>`,
      })}
      ${section && section.parent
        ? html`<div class="flex items-center gap-2 mb-4 text-sm">
            <button type="button" class="btn btn-ghost btn-sm" data-action="backToParent">${icon('arrow-left')} ${section.parent_label || 'Back'}</button>
            <span class="text-subtle">/</span><span class="font-medium text-strong">${s.scopeLabel}</span><span class="text-subtle">·</span><span>${section.label}</span>
          </div>`
        : top.length > 1 ? html`<div class="mb-4">${tabs(Object.fromEntries(top.map((x) => [x.key, x.label])), s.tab)}</div>` : ''}
      ${section ? this.sectionView(section) : ''}
      ${s.form ? this.formModal() : ''}
      ${s.outcome ? this.outcomeModal() : ''}`;
  }

  sectionView(section) {
    const s = this.state;
    const listing = s.listing;
    return html`<div class="space-y-4">
      ${section.description ? html`<p class="text-sm text-muted">${section.description}</p>` : ''}
      <div class="flex flex-wrap items-end gap-3">
        ${(section.filters || []).length
          ? html`<form data-submit="applyFilters" class="flex flex-wrap items-end gap-3">${section.filters.map((f) => field(f, s.filters, { prefix: 'filter' }))}<button type="submit" class="btn btn-secondary btn-sm">Apply</button></form>`
          : ''}
        ${section.kind !== 'info' ? html`<input type="search" class="max-w-xs" placeholder="Search" value="${s.search}" data-change="onSearch" aria-label="Search">` : ''}
        <div class="flex items-center gap-2 ml-auto">
          ${(section.toolbar || []).map((a) => html`<button type="button" class="${cls('btn btn-sm', a.primary ? 'btn-primary' : 'btn-secondary')}" data-action="toolbarAction" data-arg="${a.key}">${icon(a.icon === 'plus' ? 'plus' : 'bolt')} ${a.label}</button>`)}
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="refresh" aria-label="Reload">${icon('refresh', s.busy ? 'h-4 w-4 animate-spin' : 'h-4 w-4')}</button>
        </div>
      </div>
      ${s.listError ? alert('danger', s.listError) : ''}
      ${!listing ? (s.busy ? html`<div class="card card-body text-sm text-muted">Asking ${s.def.label}…</div>` : '') : listing.kind === 'info' ? this.infoView(listing.info) : this.tableView(section, listing.rows || [])}
    </div>`;
  }

  infoView(info) {
    if (!info || typeof info !== 'object') return dataView(info);
    return html`<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">${Object.entries(info).map(([title, body]) => html`<div class="card card-body"><h3 class="font-semibold text-strong mb-3">${title}</h3>${dataView(body)}</div>`)}</div>`;
  }

  tableView(section, rows) {
    const q = this.state.search.toLowerCase();
    const shown = rows.map((r, i) => ({ ...r, index: i })).filter((r) => !q || Object.values(r.cells).some((c) => String(c.text).toLowerCase().includes(q)));
    if (!shown.length) return empty('list', rows.length ? 'Nothing matches' : 'Nothing here yet');
    const hasActions = (section.actions || []).length > 0;
    return html`<div class="card card-flush"><div class="table-scroll"><table>
      <thead><tr>${section.columns.map((c) => html`<th>${c.label}</th>`)}${hasActions ? html`<th class="text-right">Actions</th>` : ''}</tr></thead>
      <tbody>${shown.map((r) => html`<tr>
        ${section.columns.map((c) => this.cell(c, r.cells[c.name] || { text: '' }))}
        ${hasActions
          ? html`<td class="text-right whitespace-nowrap">${this.rowActions(section, r)}</td>`
          : ''}
      </tr>`)}</tbody>
    </table></div></div>`;
  }

  /** What opens a child section (records of a zone…) or is primary stays in the row, two at most; the rest in a menu. */
  rowActions(section, r) {
    const all = section.actions.filter((a) => r.actions.includes(a.key));
    const inline = all.filter((a) => !a.danger && (a.opens || a.primary)).slice(0, 2);
    const rest = all.filter((a) => !inline.includes(a));
    const arg = (a) => JSON.stringify({ key: a.key, index: r.index });
    return html`<div class="btn-actions justify-end" style="flex-wrap: nowrap">
      ${inline.map((a) => html`<button type="button" class="btn btn-ghost btn-sm" data-action="rowAction" data-arg='${arg(a)}'>${a.label}</button>`)}
      ${rest.length
        ? html`<div class="dropdown">
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-dropdown aria-label="More actions">${icon('more')}</button>
            <div class="dropdown-menu" hidden>
              ${rest.map((a) => html`${a.danger && rest.indexOf(a) > 0 && !rest[rest.indexOf(a) - 1].danger ? html`<div class="dropdown-divider"></div>` : ''}<button type="button" class="${cls('dropdown-item', { danger: a.danger })}" data-action="rowAction" data-arg='${arg(a)}'>${a.label}</button>`)}
            </div>
          </div>`
        : ''}
    </div>`;
  }

  cell(column, c) {
    const text = c.text === '' ? html`<span class="text-subtle">—</span>` : c.text;
    if (column.format === 'badge' || column.format === 'bool') return html`<td><span class="badge ${badgeClass(c.color)}">${text}</span></td>`;
    if (c.href) return html`<td><button type="button" class="text-link" data-action="open" data-arg="${c.href}">${text} ↗</button></td>`;
    return html`<td class="${column.format === 'mono' ? 'font-mono text-xs' : ''}">${text}</td>`;
  }

  formModal() {
    const f = this.state.form;
    return modal({
      title: f.action.label,
      close: 'closeForm',
      persistent: true,
      form: 'submitForm',
      size: f.action.fields.length > 4 ? 'lg' : '',
      body: html`<div class="modal-body space-y-4">
        ${f.error ? alert('danger', f.error) : ''}
        ${f.action.confirm ? alert('warn', f.action.confirm) : ''}
        ${f.action.fields.map((fd) => field(fd, f.values, { prefix: 'act', options: this.state.formOptions[fd.name] || null }))}
      </div>`,
      footer: html`<button type="button" class="btn btn-ghost" data-action="closeForm">Cancel</button><button type="submit" class="${cls('btn', f.action.danger ? 'btn-danger' : 'btn-primary')}">${f.action.label}</button>`,
    });
  }

  outcomeModal() {
    const o = this.state.outcome;
    const text = typeof o.data === 'string' ? o.data : null;
    return modal({
      title: o.title || 'Result',
      subtitle: o.poll ? 'Still running at the provider — this updates by itself.' : '',
      close: 'closeOutcome',
      size: 'lg',
      body: html`<div class="modal-body space-y-3">
        ${o.message ? alert('info', o.message) : ''}
        ${text !== null ? html`<div class="flex items-start gap-2"><pre class="code-block flex-1">${text}</pre>${copyButton(text)}</div>` : dataView(o.data)}
        ${text !== null ? html`<p class="text-xs text-muted">Shown once: copy it now.</p>` : ''}
      </div>`,
      footer: html`<button type="button" class="btn btn-primary" data-action="closeOutcome">Done</button>`,
    });
  }
}
