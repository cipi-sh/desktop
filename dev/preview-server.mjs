#!/usr/bin/env node
// Open the interface in a browser, without Electron: the renderer is served
// as static files and every IPC channel goes over HTTP to the same Service
// the app's main process uses. Handy for UI work and for screenshots.
//
//   node dev/preview-server.mjs                      # http://127.0.0.1:5199
//   node dev/preview-server.mjs --demo http://127.0.0.1:8787
//
// --demo registers the three servers of cipi/gui's demo API (production,
// clients, staging). Start that API from a checkout of cipi-sh/gui:
//
//   php -S 127.0.0.1:8787 dev/demo/api/index.php
//
// Tokens are "encrypted" with a development cipher here (base64): the real
// app keeps them encrypted with a key in the macOS Keychain.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { Store } = require(path.join(root, 'src/main/store.js'));
const { Service } = require(path.join(root, 'src/main/service.js'));

const args = process.argv.slice(2);
const opt = (name, fallback = null) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const port = Number(opt('--port', 5199));
const demo = opt('--demo');
const dataDir = opt('--data', path.join(os.tmpdir(), 'cipi-desktop-preview'));
if (args.includes('--reset')) fs.rmSync(dataDir, { recursive: true, force: true });

const devCipher = {
  label: 'development',
  available: () => true,
  encrypt: (s) => 'dev:' + Buffer.from(String(s)).toString('base64'),
  decrypt: (s) => Buffer.from(String(s).replace(/^dev:/, ''), 'base64').toString(),
};

const clients = new Set();
const emit = (event, payload) => {
  const data = `data: ${JSON.stringify({ event, payload })}\n\n`;
  for (const res of clients) res.write(data);
};

const store = new Store(dataDir, devCipher);
const service = new Service(store, { emit });
const handlers = service.handlers();

if (demo && store.publicServers().length === 0) {
  for (const [name, profile] of [['production', 'fra1'], ['clients', 'nyc1'], ['staging', 'staging']]) {
    store.addServer({ name, url: `${demo.replace(/\/$/, '')}/${profile}`, ip: null, token: 'demo-token-' + profile + '-0123456789' });
  }
  console.log(`Registered the demo servers on ${demo}`);
}

// Channels the main process answers itself, stubbed for the browser.
Object.assign(handlers, {
  'app:info': () => ({ version: JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, electron: '—', chrome: '—', platform: 'browser', encryption: 'development', dataPath: dataDir, isDev: true }),
  'shell:open': ({ url }) => console.log('open', url),
  'clipboard:write': () => true,
  'dialog:confirm': () => true,
  'dialog:open-dump': () => {
    const file = opt('--dump');
    return file ? { path: file, name: path.basename(file), size: fs.statSync(file).size } : null;
  },
  'dialog:export-connections': () => false,
  'dialog:import-connections': () => null,
  notify: ({ title, body }) => {
    console.log('notify:', title, '—', body);
    return false;
  },
  badge: () => true,
  'theme:set': ({ theme }) => theme,
});

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (url.pathname.startsWith('/__ipc/') && req.method === 'POST') {
      const channel = decodeURIComponent(url.pathname.slice(7));
      let body = '';
      for await (const chunk of req) body += chunk;
      const handler = handlers[channel];
      if (!handler) {
        res.writeHead(404).end('Unknown channel ' + channel);
        return;
      }
      try {
        const result = await handler(body ? JSON.parse(body) : {});
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(result === undefined ? '' : JSON.stringify(result));
      } catch (e) {
        res.writeHead(500).end(String(e && e.stack || e));
      }
      return;
    }
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const file = path.join(root, 'src/renderer', rel);
    if (!file.startsWith(path.join(root, 'src/renderer')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, '127.0.0.1', () => console.log(`Cipi preview on http://127.0.0.1:${port} (data in ${dataDir})`));
