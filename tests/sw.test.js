// The service worker (sw.js) against a minimal fake of the browser's caches and network:
// install precaches the shell, online requests come from the network (and refresh the cache),
// offline requests fall back to the cache, and offline page loads fall back to index.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ORIGIN = 'https://example.test/last-ember/';

function setup() {
  const handlers = {};
  const store = new Map(); // cache name -> Map(url -> body)
  let online = true;
  const key = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href;
  class Res {
    constructor(body, ok = true) {
      this.body = body;
      this.ok = ok;
    }
    clone() {
      return new Res(this.body, this.ok);
    }
    static error() {
      return new Res(null, false);
    }
  }
  const openCache = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return {
      addAll: async (urls) => urls.forEach((u) => m.set(key(u), new Res(`net:${key(u)}`))),
      put: async (req, res) => m.set(key(req), res),
      match: async (req) => m.get(key(req)),
    };
  };
  const sandbox = {
    self: {
      location: new URL(ORIGIN),
      addEventListener: (type, fn) => { handlers[type] = fn; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async (name) => openCache(name),
      keys: async () => [...store.keys()],
      delete: async (name) => store.delete(name),
      match: async (req, opts) => {
        for (const m of store.values()) {
          let u = key(req);
          if (opts?.ignoreSearch) u = u.split('?')[0];
          if (m.has(u)) return m.get(u);
        }
        return undefined;
      },
    },
    fetch: async (req) => {
      if (!online) throw new TypeError('offline');
      return new Res(`net:${key(req)}`);
    },
    Response: Res,
    URL,
    Promise,
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), sandbox);
  const run = async (type, extra) => {
    let p = null;
    const ev = { ...extra, waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; } };
    handlers[type](ev);
    return p;
  };
  const req = (path, mode = 'cors', method = 'GET') => ({ url: new URL(path, ORIGIN).href, mode, method });
  return { run, req, store, setOnline: (v) => { online = v; } };
}

test('service worker: precache, network first, offline fallback', async () => {
  const sw = setup();
  await sw.run('install');
  await sw.run('activate');
  const cache = [...sw.store.values()][0];
  assert.ok(cache.has(`${ORIGIN}index.html`), 'shell precached');

  // online: from the network, and the cache is refreshed
  const r1 = await sw.run('fetch', { request: sw.req('src/main.js') });
  assert.equal(r1.body, `net:${ORIGIN}src/main.js`);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(cache.has(`${ORIGIN}src/main.js`), 'cached after an online fetch');

  // offline: cached files still load; an uncached page load falls back to index.html
  sw.setOnline(false);
  const r2 = await sw.run('fetch', { request: sw.req('src/main.js') });
  assert.equal(r2.body, `net:${ORIGIN}src/main.js`);
  const r3 = await sw.run('fetch', { request: sw.req('?utm=1', 'navigate') });
  assert.equal(r3.body, `net:${ORIGIN}`, 'start page ignores the query string');
  const r3b = await sw.run('fetch', { request: sw.req('old/page', 'navigate') });
  assert.equal(r3b.body, `net:${ORIGIN}index.html`, 'unknown page loads fall back to the game');
  const r4 = await sw.run('fetch', { request: sw.req('missing.js') });
  assert.equal(r4.ok, false, 'uncached non-page request fails cleanly offline');

  // other origins and non-GET requests are left to the browser
  assert.equal(await sw.run('fetch', { request: { url: 'https://other.test/x.js', method: 'GET', mode: 'cors' } }), null);
  assert.equal(await sw.run('fetch', { request: sw.req('x', 'cors', 'POST') }), null);
});
