import { Component } from '../component.js';
import { html, cls } from '../lib/html.js';
import { invoke, on, api } from '../bridge.js';
import { icon, pageHeader, alert, modal, notify, confirmDialog, empty, envBadge } from '../ui.js';
import { ago } from '../lib/format.js';

async function call(channel, args) {
  const answer = await invoke(channel, args);
  if (answer && answer.ok === false) throw new Error((answer.error && answer.error.message) || 'Failed.');
  return answer && typeof answer === 'object' && 'result' in answer ? answer.result : answer;
}

const short = (h) => (h ? String(h).slice(0, 7) : '');
const STATUS = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', U: 'conflict', '?': 'new' };

/**
 * Git — a repository as a deploy platform sees it: each branch, here and on
 * origin, next to the apps and previews of every Cipi server built from it
 * and the commit they serve. What a deploy would put live, before it does.
 */
export class GitPage extends Component {
  constructor(app, params, query) {
    super(app);
    this.state = { repos: null, path: query.repo || '', site: query.site || '', data: null, error: null, busy: {}, diff: null, compare: null, branchForm: null, message: '' };
  }

  title() {
    return 'Git';
  }

  async init() {
    this.offs = [on('git:changed', (p) => p.path === this.state.path && this.load())];
    const repos = (await invoke('git:repos')) || [];
    let path = this.state.path;
    if (!path && this.state.site) path = (repos.find((r) => r.site === this.state.site) || {}).path || '';
    if (!path && repos[0]) path = repos[0].path;
    this.setState({ repos, path });
    if (path) await this.load();
  }

  destroy() {
    for (const off of this.offs || []) off();
    super.destroy();
  }

  refresh() {
    return this.load();
  }

  async load() {
    try {
      const data = await call('git:overview', { path: this.state.path });
      this.setState({ data, error: null });
    } catch (e) {
      this.setState({ data: null, error: e.message });
    }
  }

  pickRepo(path) {
    this.setState({ path, data: null, compare: null, diff: null });
    this.app.setQuery({ repo: path, site: null });
    return this.load();
  }

  async addRepo() {
    const path = await invoke('dialog:open-folder', { title: 'A Git repository' });
    if (!path) return;
    try {
      await call('git:add', { path });
      const repos = await invoke('git:repos');
      this.setState({ repos });
      return this.pickRepo(path);
    } catch (e) {
      notify.error(e.message);
    }
  }

  async act(action, args = {}, done = null) {
    this.setState({ busy: { ...this.state.busy, [action]: true } });
    try {
      const out = await call('git:action', { path: this.state.path, action, args });
      if (done) notify.success(typeof done === 'function' ? done(out) : done);
      await this.load();
      return true;
    } catch (e) {
      notify.error(e.message);
      return false;
    } finally {
      this.setState({ busy: { ...this.state.busy, [action]: false } });
    }
  }

  fetch() {
    return this.act('fetch', {}, 'Fetched from origin.');
  }
  pull() {
    return this.act('pull', {}, 'Up to date with origin (rebased).');
  }
  push() {
    return this.act('push', {}, 'Pushed. Apps that deploy on push are on their way.');
  }
  stash() {
    return this.act('stash', {}, 'Changes stashed.');
  }
  stashPop() {
    return this.act('stash-pop', {}, 'Stash applied.');
  }
  stage(path) {
    return this.act('stage', { path });
  }
  unstage(path) {
    return this.act('unstage', { path });
  }
  stageAll() {
    return this.act('stage-all', {});
  }
  async discard(argsJson) {
    const [path, untracked] = JSON.parse(argsJson);
    if (!(await confirmDialog(`Discard the changes of ${path}?`, { label: 'Discard', danger: true, detail: untracked ? 'The new file is deleted.' : 'The file goes back to its last commit.' }))) return;
    return this.act('discard', { path, untracked: untracked ? '1' : '0' });
  }
  onMessage(value) {
    this.state.message = value;
  }
  async commit() {
    const message = this.root.querySelector('#commit-message')?.value || '';
    if (await this.act('commit', { message }, 'Committed.')) this.setState({ message: '' });
  }
  checkout(branch) {
    return this.act('checkout', { branch: branch.replace(/^origin\//, '') }, `On ${branch.replace(/^origin\//, '')}.`);
  }
  async merge(branch) {
    if (!(await confirmDialog(`Merge ${branch} into ${this.state.data.status.branch}?`, { label: 'Merge' }))) return;
    return this.act('merge', { branch }, `${branch} merged.`);
  }
  async remove(branch) {
    const previews = this.state.data.targets.filter((t) => t.preview_of && t.branch === branch);
    const ok = await confirmDialog(`Delete the branch ${branch}?`, {
      label: 'Delete',
      danger: true,
      detail: previews.length ? `Its preview${previews.length > 1 ? 's' : ''} (${previews.map((p) => p.domain).join(', ')}) will be removed by Cipi when the branch is deleted on origin.` : 'Local only, unless it is on origin too: then on origin as well.',
    });
    if (!ok) return;
    const onOrigin = this.state.data.branches.some((b) => b.remote && b.name === 'origin/' + branch);
    return this.act('delete-branch', { branch, remote: onOrigin ? '1' : '0' }, `${branch} deleted.`);
  }

  async showDiff(argsJson) {
    const [file, staged] = JSON.parse(argsJson);
    try {
      this.setState({ diff: { file, text: await call('git:diff', { path: this.state.path, file, staged }) } });
    } catch (e) {
      notify.error(e.message);
    }
  }
  closeDiff() {
    this.setState({ diff: null });
  }

  openBranch() {
    this.setState({ branchForm: { name: '' } });
  }
  closeBranch() {
    this.setState({ branchForm: null });
  }
  async createBranch() {
    const name = this.root.querySelector('#branch-name')?.value || '';
    if (await this.act('branch', { name }, `On the new branch ${name}.`)) this.setState({ branchForm: null });
  }

  /** What a deploy of the branch would put live on a target. */
  async compareTarget(index) {
    const t = this.state.data.targets[Number(index)];
    const ref = this.state.data.branches.some((b) => b.name === 'origin/' + t.branch) ? 'origin/' + t.branch : t.branch;
    try {
      const c = await call('git:compare', { path: this.state.path, from: t.commit, to: ref });
      this.setState({ compare: { target: t, ref, ...c } });
    } catch (e) {
      notify.error(e.message);
    }
  }
  closeCompare() {
    this.setState({ compare: null });
  }

  deploy(index) {
    const t = this.state.data.targets[Number(index)];
    this.setState({ compare: null });
    return this.app.jobs.start({ serverId: t.server_id, label: `Deploy ${t.app}`, request: (a) => a.post(`/apps/${t.app}/deploy`), owner: this });
  }

  async promote(argsJson) {
    const [from, to] = JSON.parse(argsJson);
    if (!(await confirmDialog(`Merge ${from} into ${to} and push?`, { label: 'Promote', detail: `The apps that deploy ${to} on push will deploy it.` }))) return;
    return this.act('promote', { from, to }, `${from} merged into ${to} and pushed.`);
  }

  async createPreview(argsJson) {
    const [index, branch] = JSON.parse(argsJson);
    const t = this.state.data.targets[Number(index)];
    try {
      await this.app.jobs.start({ serverId: t.server_id, label: `Preview of ${branch}`, request: (a) => a.post(`/apps/${t.app}/previews`, { branch }), owner: this });
    } catch (e) {
      notify.error(e.message);
    }
  }

  onJobCompleted() {
    return this.load();
  }

  // ── View ───────────────────────────────────────────────────────────

  view() {
    const s = this.state;
    if (!s.repos) return html`<div class="card card-body text-sm text-muted">Reading your repositories…</div>`;
    const header = pageHeader({
      eyebrow: 'This Mac',
      title: 'Git',
      subtitle: 'Each branch here, on origin, and where Cipi serves it.',
      actions: html`${s.repos.length ? html`<select aria-label="Repository" data-change="pickRepo">${s.repos.map((r) => html`<option value="${r.path}" ${r.path === s.path ? 'selected' : ''}>${r.name}${r.branch ? ' · ' + r.branch : ''}</option>`)}</select>` : ''}
        <button type="button" class="btn btn-secondary btn-sm" data-action="addRepo">${icon('plus')} Add a repository</button>`,
    });
    if (!s.repos.length) return html`${header}${empty('branch', 'No repository yet', 'Local sites that are Git repositories show up here, or add one.', html`<button type="button" class="btn btn-primary btn-sm" data-action="addRepo">Add a repository</button>`)}`;
    if (s.error) return html`${header}${alert('danger', s.error)}`;
    if (!s.data) return html`${header}<div class="card card-body text-sm text-muted">Reading ${s.path}…</div>`;
    const d = s.data;
    return html`${header}
      <div class="flex flex-wrap items-center gap-2 mb-4">
        <span class="badge badge-accent">${icon('branch', 'h-3.5 w-3.5')} ${d.status.branch}</span>
        ${d.status.upstream ? html`<span class="text-xs text-muted">${d.status.upstream} · ${d.status.ahead} to push · ${d.status.behind} to pull</span>` : html`<span class="text-xs text-muted">not on origin yet</span>`}
        <span class="text-2xs text-subtle font-mono">${d.remote || 'no origin'}</span>
        <div class="btn-group ml-auto">
          <button type="button" class="btn btn-secondary btn-sm" data-action="fetch">${icon('refresh')} Fetch</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="pull" ${d.status.behind ? '' : 'disabled'}>${icon('download')} Pull</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="push" ${d.status.ahead || !d.status.upstream ? '' : 'disabled'}>${icon('upload')} Push</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="openBranch">${icon('plus')} Branch</button>
        </div>
      </div>
      <div class="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div class="xl:col-span-3 space-y-4">${this.mapView(d)}${this.targetsView(d)}</div>
        <div class="xl:col-span-2">${this.workTree(d.status)}</div>
      </div>
      ${s.diff ? modal({ title: s.diff.file, close: 'closeDiff', size: 'lg', body: html`<div class="modal-body"><pre class="code-block diff">${s.diff.text.split('\n').map((l) => html`<span class="${cls({ 'diff-add': l.startsWith('+') && !l.startsWith('+++'), 'diff-del': l.startsWith('-') && !l.startsWith('---'), 'diff-hunk': l.startsWith('@@') })}">${l}\n</span>`)}</pre></div>` }) : ''}
      ${s.compare ? this.compareModal() : ''}
      ${s.branchForm ? modal({ title: 'New branch', subtitle: `From ${d.status.branch}; you switch to it.`, close: 'closeBranch', form: 'createBranch', body: html`<div class="modal-body"><label for="branch-name">Name</label><input id="branch-name" type="text" placeholder="feature/checkout" autofocus></div>`, footer: html`<button type="button" class="btn btn-ghost" data-action="closeBranch">Cancel</button><button type="submit" class="btn btn-primary">Create</button>` }) : ''}`;
  }

  /** Branches: here, on origin, on Cipi. */
  mapView(d) {
    const names = new Map();
    for (const b of d.branches) {
      const name = b.remote ? b.name.replace(/^origin\//, '') : b.name;
      if (b.remote && !b.name.startsWith('origin/')) continue;
      const row = names.get(name) || { name };
      if (b.remote) row.origin = b;
      else row.local = b;
      names.set(name, row);
    }
    const targetsOf = (name) => d.targets.map((t, i) => ({ ...t, index: i })).filter((t) => t.branch === name);
    const rows = [...names.values()].sort((a, b) => (targetsOf(b.name).length - targetsOf(a.name).length) || a.name.localeCompare(b.name));
    const production = d.targets.find((t) => t.env === 'production' && !t.preview_of);
    return html`<div class="card card-flush"><div class="table-scroll"><table>
      <thead><tr><th>Branch</th><th>Here</th><th>origin</th><th>Cipi</th><th class="text-right"></th></tr></thead>
      <tbody>${rows.map((r) => {
        const targets = targetsOf(r.name);
        const current = r.local && r.local.current;
        return html`<tr>
          <td><span class="${cls('font-medium', current ? 'text-accent' : 'text-strong')}">${r.name}</span>${current ? html` <span class="text-2xs text-subtle">checked out</span>` : ''}
            <p class="text-2xs text-subtle truncate">${(r.local || r.origin).subject} · ${ago((r.local || r.origin).date, true)}</p></td>
          <td class="text-xs">${r.local ? (r.local.ahead || r.local.behind ? html`${r.local.ahead ? `${r.local.ahead}↑ ` : ''}${r.local.behind ? `${r.local.behind}↓` : ''}` : r.local.upstream ? 'in sync' : html`<span class="text-subtle">local only</span>`) : html`<span class="text-subtle">—</span>`}</td>
          <td class="text-xs font-mono">${r.origin ? short(r.origin.head) : html`<span class="text-subtle font-sans">not pushed</span>`}</td>
          <td>${targets.length
            ? targets.map((t) => html`<button type="button" class="badge ${t.preview_of ? 'badge-blue' : t.env === 'production' ? 'badge-green' : 'badge-env'} mr-1" data-action="compareTarget" data-arg="${t.index}" title="${t.server} · ${t.app}${t.commit ? ' · live ' + short(t.commit) : ''}">${t.preview_of ? 'preview' : t.env} · ${t.app}${t.commit && r.origin && r.origin.head !== t.commit ? ' ●' : ''}</button>`)
            : production && r.name !== production.branch && r.origin ? html`<button type="button" class="text-2xs text-link" data-action="createPreview" data-arg='${JSON.stringify([production.index ?? d.targets.indexOf(production), r.name])}'>Create preview</button>` : html`<span class="text-subtle text-xs">—</span>`}</td>
          <td class="text-right whitespace-nowrap">
            ${!current && r.local ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="checkout" data-arg="${r.name}">Switch</button>` : ''}
            ${!r.local && r.origin ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="checkout" data-arg="${r.name}">Check out</button>` : ''}
            ${!current && r.local ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="merge" data-arg="${r.name}" title="Merge into ${d.status.branch}">Merge</button>` : ''}
            ${production && r.name !== production.branch && r.origin && !targets.some((t) => !t.preview_of) ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="promote" data-arg='${JSON.stringify([r.name, production.branch])}' title="Merge into ${production.branch} and push">Promote</button>` : ''}
            ${!current && r.local ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="remove" data-arg="${r.name}" aria-label="Delete ${r.name}">${icon('trash')}</button>` : ''}
          </td>
        </tr>`;
      })}</tbody></table></div></div>
      <p class="text-2xs text-subtle mt-1">● the app serves an older commit than origin: click it to see what a deploy would bring.</p>`;
  }

  targetsView(d) {
    if (!d.targets.length) {
      return alert('info', html`No app of your servers is built from <span class="font-mono">${d.remote || 'this repository'}</span>. Create one from Apps → New app with this repository.`);
    }
    return html`<div class="card card-flush"><div class="table-scroll"><table>
      <thead><tr><th>App</th><th>Server</th><th>Branch</th><th>Live</th><th class="text-right"></th></tr></thead>
      <tbody>${d.targets.map((t, i) => html`<tr>
        <td><a class="font-medium text-strong" href="#/apps/${t.server_id}/${t.app}">${t.app}</a> ${t.preview_of ? html`<span class="badge badge-blue">preview of ${t.preview_of}</span>` : envBadge(t.env)}<p class="text-2xs text-subtle">${t.domain}</p></td>
        <td class="text-xs">${t.server}</td><td class="text-xs font-mono">${t.branch}</td>
        <td class="text-xs">${t.commit ? html`<span class="font-mono">${short(t.commit)}</span> <span class="text-subtle">${t.subject || ''}</span>` : html`<span class="text-subtle">${t.error || 'not deployed yet'}</span>`}</td>
        <td class="text-right whitespace-nowrap"><button type="button" class="btn btn-ghost btn-sm" data-action="compareTarget" data-arg="${i}">What would go live</button><button type="button" class="btn btn-secondary btn-sm" data-action="deploy" data-arg="${i}">${icon('rocket')} Deploy</button></td>
      </tr>`)}</tbody></table></div></div>`;
  }

  workTree(st) {
    const staged = st.files.filter((f) => f.staged !== '.' && f.staged !== '?');
    const unstaged = st.files.filter((f) => f.unstaged !== '.');
    const row = (f, isStaged) => html`<div class="flex items-center gap-2 py-1 text-sm">
      <span class="badge badge-neutral w-16 justify-center text-2xs">${STATUS[isStaged ? f.staged : f.unstaged] || (isStaged ? f.staged : f.unstaged)}</span>
      <button type="button" class="text-left truncate flex-1 font-mono text-xs" data-action="showDiff" data-arg='${JSON.stringify([f.path, isStaged])}' title="${f.path}">${f.path}</button>
      ${isStaged
        ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="unstage" data-arg="${f.path}">Unstage</button>`
        : html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="discard" data-arg='${JSON.stringify([f.path, f.unstaged === '?'])}' aria-label="Discard">${icon('rollback')}</button><button type="button" class="btn btn-ghost btn-sm" data-action="stage" data-arg="${f.path}">Stage</button>`}
    </div>`;
    return html`<div class="card card-body space-y-3">
      <div class="flex items-center justify-between"><h3 class="font-semibold text-strong">Changes</h3>
        <div class="btn-group">${unstaged.length ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="stageAll">Stage all</button>` : ''}${st.files.length ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="stash">Stash</button>` : html`<button type="button" class="btn btn-ghost btn-sm" data-action="stashPop">Pop stash</button>`}</div></div>
      ${!st.files.length ? html`<p class="text-sm text-muted">Nothing to commit.</p>` : ''}
      ${staged.length ? html`<div><p class="text-2xs uppercase text-subtle mb-1">Staged</p>${staged.map((f) => row(f, true))}</div>` : ''}
      ${unstaged.length ? html`<div><p class="text-2xs uppercase text-subtle mb-1">Not staged</p>${unstaged.map((f) => row(f, false))}</div>` : ''}
      ${staged.length
        ? html`<form data-submit="commit" class="space-y-2"><textarea id="commit-message" rows="3" placeholder="What changes, in a line (then why, below)" data-change="onMessage">${this.state.message}</textarea>
            <div class="flex items-center gap-2"><button type="submit" class="btn btn-primary btn-sm">Commit to ${st.branch}</button><span class="text-2xs text-subtle">.env files and secrets are refused.</span></div></form>`
        : ''}
    </div>`;
  }

  compareModal() {
    const c = this.state.compare;
    const t = c.target;
    const index = this.state.data.targets.indexOf(t);
    return modal({
      title: `What a deploy of ${t.app} would put live`,
      subtitle: `${t.server} · ${t.branch} · live ${short(t.commit) || 'nothing yet'} → ${c.ref}`,
      close: 'closeCompare',
      size: 'lg',
      body: html`<div class="modal-body space-y-3">
        ${!t.commit ? alert('info', 'This app has no deploy yet: the whole branch goes live.') : !c.known ? alert('warn', `The live commit ${short(t.commit)} is not in this clone: fetch first.`) : ''}
        ${c.known && !c.commits.length ? alert('success', 'Nothing new: the app serves what the branch has.') : ''}
        ${c.migrations.length ? alert('warn', html`<p>${c.migrations.length} new migration${c.migrations.length > 1 ? 's' : ''} will run:</p><ul class="font-mono text-xs mt-1">${c.migrations.map((m) => html`<li>${m}</li>`)}</ul>`, 'Database') : ''}
        ${c.cipi_yml ? alert('info', 'cipi.yml changes: check its plan on the app\'s cipi.yml tab (applied after the deploy when auto-apply is on).', 'Server settings') : ''}
        ${c.lockfiles.length ? html`<p class="text-xs text-muted">Dependencies change: ${c.lockfiles.join(', ')}.</p>` : ''}
        ${c.env_example ? html`<p class="text-xs text-muted">.env.example changes: compare it with the app's environment.</p>` : ''}
        ${c.commits.length ? html`<div><p class="text-2xs uppercase text-subtle mb-1">${c.commits.length} commit${c.commits.length > 1 ? 's' : ''}</p>${c.commits.map((x) => html`<div class="flex gap-2 text-sm py-0.5"><span class="font-mono text-xs text-subtle">${x.short}</span><span class="flex-1 truncate">${x.subject}</span><span class="text-2xs text-subtle">${x.author} · ${ago(x.date, true)}</span></div>`)}</div>` : ''}
        ${c.files.length ? html`<details><summary class="text-xs text-muted cursor-pointer">${c.files.length} files</summary><div class="font-mono text-2xs mt-2 space-y-0.5">${c.files.map((f) => html`<div>${f.staged} ${f.from ? f.from + ' → ' : ''}${f.path}</div>`)}</div></details>` : ''}
      </div>`,
      footer: html`<button type="button" class="btn btn-ghost" data-action="closeCompare">Close</button><button type="button" class="btn btn-primary" data-action="deploy" data-arg="${index}">${icon('rocket')} Deploy ${t.app}</button>`,
    });
  }
}
