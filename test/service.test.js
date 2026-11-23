// The main process: tokens encrypted at rest, API errors shaped like cipi/gui's, dump uploads in chunks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/main/store');
const { Service } = require('../src/main/service');
const { CipiApiClient } = require('../src/main/cipi-api');

const cipher = {
  label: 'test',
  available: () => true,
  encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'),
  decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString(),
};

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cipi-test-'));

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const key = `${init.method} ${new URL(url).pathname}`;
    const route = routes[key];
    if (!route) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    const [status, body] = typeof route === 'function' ? route(url, init) : route;
    return new Response(JSON.stringify(body), { status });
  };
  fn.calls = calls;
  return fn;
}

test('tokens never reach the file in clear text, nor the renderer', () => {
  const dir = tmp();
  const store = new Store(dir, cipher);
  const id = store.addServer({ name: 'fra1', url: 'https://fra1.example.com', ip: null, token: 'secret-token-123456' });
  const onDisk = fs.readFileSync(path.join(dir, 'cipi-desktop.json'), 'utf8');
  assert.ok(!onDisk.includes('secret-token-123456'));
  const pub = store.publicServers()[0];
  assert.equal(pub.token_hint, '…3456');
  assert.ok(!JSON.stringify(pub).includes('secret-token'));
  assert.equal(store.credentials(id).token, 'secret-token-123456');
});

test('saveServer validates, normalises and tests the connection', async () => {
  const store = new Store(tmp(), cipher);
  const fetch = fakeFetch({
    'GET /api/status': [200, { data: { system: { cipi: '5.9.0', api: '1.39', ip: '203.0.113.5' } } }],
    'GET /api/ip-whitelist': [200, { data: { client_ip: '198.51.100.7', allow_all: true, entries: ['*'] } }],
  });
  const service = new Service(store, { fetch });
  const bad = await service.saveServer({ name: 'bad name', url: '', token: '' });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['name', 'token', 'url']);

  const ok = await service.saveServer({ name: 'fra1', url: 'fra1.example.com/', ip: '203.0.113.5', token: 'Bearer abcdefghijkl' });
  assert.equal(ok.ok, true);
  assert.equal(ok.test.ok, true);
  assert.equal(ok.test.client_ip, '198.51.100.7');
  assert.equal(store.server(ok.id).url, 'https://fra1.example.com');
  assert.equal(store.credentials(ok.id).token, 'abcdefghijkl');
  assert.equal(fetch.calls[0].init.headers.Authorization, 'Bearer abcdefghijkl');
});

test('API errors carry the status and only some of them mark the server', async () => {
  const store = new Store(tmp(), cipher);
  const id = store.addServer({ name: 'a', url: 'https://a.example.com', token: 'tttttttttttt' });
  const service = new Service(store, {
    fetch: fakeFetch({
      'GET /api/apps/missing': [404, { error: "App 'missing' not found" }],
      'GET /api/status': [401, { message: 'Unauthenticated.' }],
    }),
  });
  const notFound = await service.call({ serverId: id, path: '/apps/missing' });
  assert.deepEqual(notFound, { ok: false, error: { message: "App 'missing' not found", status: 404, details: null } });
  assert.equal(store.server(id).last_error, null);
  const unauth = await service.call({ serverId: id, path: '/status' });
  assert.equal(unauth.error.status, 401);
  assert.equal(store.server(id).last_error, 'Unauthenticated.');
});

test('a server that cannot be reached answers 503 with the connection detail', async () => {
  const client = new CipiApiClient({ url: 'https://x.example.com', token: 't' }, { fetch: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(client.request('get', '/status'), (e) => e.status === 503 && e.details.connection === 'fetch failed');
});

test('a dump is uploaded in the chunks the server asks for', async () => {
  const store = new Store(tmp(), cipher);
  const id = store.addServer({ name: 'a', url: 'https://a.example.com', token: 'tttttttttttt' });
  const file = path.join(tmp(), 'shop.sql.gz');
  fs.writeFileSync(file, Buffer.alloc(10 * 1024, 1));
  const chunks = [];
  const events = [];
  const fetch = fakeFetch({
    'POST /api/dbs/uploads': [200, { data: { upload_id: 'u-1', chunk_size: 4096, chunks: 3, size: 10240 } }],
    'POST /api/dbs/uploads/u-1/chunks': (url, init) => {
      chunks.push(init.body.get('index'));
      return [200, { data: { complete: chunks.length === 3 } }];
    },
  });
  const service = new Service(store, { fetch, emit: (e, p) => events.push([e, p.sent]) });
  const result = await service.uploadDump({ serverId: id, file, uploadKey: 'k' });
  assert.deepEqual(result, { ok: true, upload_id: 'u-1' });
  assert.deepEqual(chunks, ['0', '1', '2']);
  assert.deepEqual(events.map((e) => e[1]), [4096, 8192, 10240]);
});
