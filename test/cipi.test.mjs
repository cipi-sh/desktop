// The parts of cipi/gui ported to the interface: what a server answers, read the same way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DeployLog, Jobs, normalizeApp, appKind, BuildCommand, PhpVersions, AppEnv, Presets, friendlyError } from '../src/renderer/js/lib/cipi.js';

test('normalizeApp tells custom, Node and Laravel apps apart', () => {
  assert.equal(appKind(normalizeApp({ app: 'blog', engine: null })), 'custom');
  assert.equal(appKind(normalizeApp({ app: 'web', node: 'true', engine: null })), 'node');
  assert.equal(appKind(normalizeApp({ app: 'shop', engine: 'mariadb' })), 'laravel');
  const a = normalizeApp({ app: 'shop', octane: true, env: '' });
  assert.equal(a.octane, 'frankenphp');
  assert.equal(a.env, 'production');
});

test('DeployLog reads the banners Cipi 5.6+ writes and matches them to the ledger', () => {
  const log = [
    '[2026-11-20 10:00:00] ===== deploy start  app=shop trigger=panel branch=main from-release=4 =====',
    'task deploy:info',
    '[2026-11-20 10:01:02] ===== deploy OK  app=shop release=5 duration=62s exit=0 =====',
    'post-deploy: ok',
    '[2026-11-21 10:00:00] ===== deploy start  app=shop trigger=webhook branch=main from-release=5 =====',
    '[2026-11-21 10:00:30] ===== deploy FAILED  app=shop release=5 duration=30s exit=1 =====',
  ];
  const sections = DeployLog.sections(log);
  assert.equal(sections.length, 2);
  assert.equal(sections[0].trigger, 'panel');
  assert.deepEqual(DeployLog.slice(log, sections[0]), log.slice(0, 4));
  const records = [
    { event: 'failed', release: '6' },
    { event: 'published', release: '5' },
  ];
  assert.deepEqual(DeployLog.match(records, DeployLog.banners(log)), { 0: 30, 1: 62 });
  assert.equal(DeployLog.format(54), '54s');
  assert.equal(DeployLog.format(62), '1m02s');
  assert.equal(DeployLog.format(3720), '1h02m');
});

test('Jobs finds the error, the secrets and a published deploy', () => {
  assert.equal(Jobs.extractError('\u001b[31m[ERROR] Repository not found\u001b[0m\n'), 'Repository not found');
  assert.equal(Jobs.deployPublished('…\nSuccessfully deployed!\n[WARN] Post-deploy: 1 of 2 failed'), true);
  assert.match(Jobs.publishedDeployError('Successfully deployed!\n[WARN] Post-deploy: 1 of 2 failed', 1), /exited with code 1 afterwards: Post-deploy/);
  const secrets = Jobs.secrets({ ssh: { user: 'shop', password: 'p' }, database: { user: 'shop', password: 'd' }, deploy_key: 'ssh-ed25519 AAA' });
  assert.deepEqual(secrets.map((s) => [s.label, s.masked]), [['SSH / SFTP user', false], ['SSH password', true], ['Database user', false], ['Database password', true], ['Deploy key', false]]);
  assert.equal(Jobs.ymlApply({ outcome: 'partial', applied: 2, failed: 1, failures: ['x'] }).failed, 1);
  assert.equal(Jobs.ymlApply({ outcome: 'nope' }), null);
});

test('BuildCommand refuses what the server refuses', () => {
  assert.equal(BuildCommand.error('npm ci && npm run build'), null);
  assert.match(BuildCommand.error('npm run build | tee x'), /Pipes/);
  assert.match(BuildCommand.error('make build'), /Start the build command/);
});

test('PhpVersions keeps legacy versions apart', () => {
  const data = { installable: ['8.3', '8.4', '8.5'], versions: [{ version: '7.4' }, { version: '8.4' }, { version: '8.5' }] };
  assert.deepEqual(PhpVersions.legacy(data), ['7.4']);
  assert.deepEqual(PhpVersions.assignable(data), ['8.4', '8.5']);
});

test('AppEnv, Presets and friendly errors', () => {
  assert.ok(AppEnv.valid('staging'));
  assert.ok(!AppEnv.valid('Staging'));
  assert.equal(Presets.normalize('artisan', 'php artisan  migrate --force'), 'migrate --force');
  assert.match(Presets.error({ presets: {} }, 'artisan', 'migrate --force'), /already in the list/);
  assert.match(friendlyError({ message: 'Unauthenticated.', status: 401 }), /rejected the API token/);
});

test('apps made with a framework read as their framework, keep the server kind', async () => {
  const { normalizeApp, appKind, appType, appKindLabel, appRuntimeLabel, appCanHavePreviews, appPreviewOf } = await import('../src/renderer/js/lib/cipi.js');
  const wp = normalizeApp({ app: 'blog', custom: true, framework: 'wordpress', repository: 'git@github.com:a/b.git', php: '8.4' });
  assert.equal(appKind(wp), 'custom');
  assert.equal(appType(wp), 'wordpress');
  assert.equal(appKindLabel(wp), 'WordPress');
  assert.equal(appCanHavePreviews(wp), true);

  const go = normalizeApp({ app: 'api', node: true, node_mode: 'ssr', framework: 'laravel-go', repository: 'git@github.com:a/c.git' });
  assert.equal(appKind(go), 'node');
  assert.equal(appType(go), 'laravel-go');
  assert.equal(appRuntimeLabel(go), 'Go · blue/green');

  // A Node framework preset is not an app framework.
  const next = normalizeApp({ app: 'web', node: true, node_mode: 'ssr', framework: 'next' });
  assert.equal(appType(next), 'node');
  assert.equal(next.framework, 'next');
  assert.equal(appType(normalizeApp({ app: 'x', framework: 'toString' })), 'laravel');

  const custom = normalizeApp({ app: 'site', custom: true, repository: 'git@github.com:a/d.git' });
  assert.equal(appCanHavePreviews(custom), false);
  const preview = normalizeApp({ app: 'shopfeat', preview_of: 'shop', repository: 'git@github.com:a/e.git' });
  assert.equal(appPreviewOf(preview), 'shop');
  assert.equal(appCanHavePreviews(preview), false);
});
