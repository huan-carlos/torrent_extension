const path = require('node:path');
const http = require('node:http');
const base = require('@playwright/test');

const EXTENSION = path.resolve(__dirname, '../../extension');
const magnet = (n, extra = '') => `magnet:?xt=urn:btih:${String(n).padStart(40, '0')}${extra}`;

const test = base.test.extend({
  context: async ({}, use) => {
    const context = await base.chromium.launchPersistentContext('', {
      channel: 'chromium',
      // O Playwright desliga o cache de voltar/avançar; o usuário real o tem ligado.
      ignoreDefaultArgs: ['--disable-back-forward-cache'],
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    });
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')));
  },
  // Servidor local; cada teste registra as próprias rotas com server.route(caminho, corpo | handler).
  server: async ({}, use) => {
    const routes = new Map();
    const server = http.createServer((req, res) => {
      const route = routes.get(req.url.split('?')[0]);
      if (typeof route === 'function') return route(req, res);
      res.writeHead(route === undefined ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(route ?? '');
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    const url = `http://127.0.0.1:${server.address().port}`;
    await use({
      url,
      route: (p, body) => routes.set(p, body),
    });
    server.closeAllConnections();
    server.close();
  },
  page: async ({ context, worker }, use) => {
    await use(await context.newPage());
  },
  linksOfTab: async ({ worker }, use) => {
    await use((page) => worker.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
      if (!tab) return [];
      const k = `tab:${tab.id}`;
      return (await chrome.storage.session.get(k))[k]?.links ?? [];
    }, page.url()));
  },
  // Hashes da aba como números, em ordem: facilita comparar com magnet(n).
  numbers: async ({ linksOfTab }, use) => {
    await use((page) => async () => (await linksOfTab(page)).map((l) => Number(l.hash.slice(5))).sort((a, b) => a - b));
  },
});

module.exports = { test, expect: base.expect, magnet };
