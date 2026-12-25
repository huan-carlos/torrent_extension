const { test, expect, magnet } = require('./fixtures');

// A página monta o magnet por concatenação: ele nunca aparece escrito no DOM.
const PAGE = `<!doctype html><meta charset="utf-8"><div id="h"></div>
<script>window.M = (n) => 'magnet:?xt=urn:btih:' + String(n).padStart(40, '0');</script>`;

async function open(page, server) {
  server.route('/', PAGE);
  await page.goto(server.url + '/');
  await page.waitForTimeout(300); // deixa o lote da carga inicial ser processado
}

function body(server, path, type, content) {
  server.route(path, (req, res) => {
    res.writeHead(200, { 'content-type': type });
    res.end(content);
  });
}

const triggers = {
  'window.open': () => { window.open(M(1)); },
  'click() em âncora fora do DOM': () => { const a = document.createElement('a'); a.href = M(1); a.click(); },
  'dispatchEvent(click) em âncora fora do DOM': () => { const a = document.createElement('a'); a.href = M(1); a.dispatchEvent(new MouseEvent('click')); },
  'form.submit() fora do DOM': () => { const f = document.createElement('form'); f.action = M(1); f.submit(); },
  'input.value': async () => { const i = document.createElement('input'); document.body.append(i); await new Promise((r) => setTimeout(r, 300)); i.value = M(1); },
  'textarea.value': async () => { const t = document.createElement('textarea'); document.body.append(t); await new Promise((r) => setTimeout(r, 300)); t.value = M(1); },
  'clipboard.writeText': () => { navigator.clipboard.writeText(M(1)).catch(() => {}); },
  'attachShadow depois de o host estar na página': () => {
    const root = document.getElementById('h').attachShadow({ mode: 'open' });
    root.innerHTML = `<a href="${M(1)}">s</a>`;
  },
  'location.href': () => { location.href = M(1); },
  'location.assign': () => { location.assign(M(1)); },
};

for (const [name, trigger] of Object.entries(triggers)) {
  test(`gatilho: ${name}`, async ({ page, server, numbers }) => {
    await open(page, server);
    await page.evaluate(trigger);
    await expect.poll(numbers(page)).toEqual([1]);
  });
}

const responses = {
  'fetch texto': ['text/plain', magnet(1), () => fetch('/data').then((r) => r.text())],
  'fetch JSON': ['application/json', JSON.stringify({ u: magnet(1, '&dn=a') }).replace('&', '\\u0026'), () => fetch('/data').then((r) => r.json())],
  'XMLHttpRequest texto': ['text/html', magnet(1), () => { const x = new XMLHttpRequest(); x.open('GET', '/data'); x.send(); }],
  'XMLHttpRequest json': ['application/json', JSON.stringify([magnet(1)]), () => { const x = new XMLHttpRequest(); x.open('GET', '/data'); x.responseType = 'json'; x.send(); }],
};

for (const [name, [type, content, request]] of Object.entries(responses)) {
  test(`resposta: ${name}`, async ({ page, server, numbers, linksOfTab }) => {
    body(server, '/data', type, content);
    await open(page, server);
    await page.evaluate(request);
    await expect.poll(numbers(page)).toEqual([1]);
    expect((await linksOfTab(page))[0].source).toBe('network');
  });
}

test('redirecionamento 302 do servidor para magnet', async ({ page, server, numbers }) => {
  server.route('/download', (req, res) => { res.writeHead(302, { location: magnet(1) }); res.end(); });
  await open(page, server);
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<a id="d" href="/download">Download</a>'); });
  await page.click('#d');
  await expect.poll(numbers(page)).toEqual([1]);
});

test('resposta buscada logo antes do pushState permanece', async ({ page, server, numbers }) => {
  body(server, '/data', 'text/plain', magnet(1));
  await open(page, server);
  await page.evaluate(async () => { await (await fetch('/data')).text(); await new Promise((r) => setTimeout(r, 300)); history.pushState({}, '', '/tela-2'); });
  await page.waitForTimeout(1000);
  expect(await numbers(page)()).toEqual([1]);
});

test('não interfere: fetch rejeitado continua igual e sem tratamento ainda avisa', async ({ page, server }) => {
  await open(page, server);
  const result = await page.evaluate(async () => {
    const caught = await fetch('http://127.0.0.1:1/').catch((e) => e.constructor.name);
    const unhandled = await new Promise((done) => {
      addEventListener('unhandledrejection', (e) => done(e.reason.constructor.name), { once: true });
      fetch('http://127.0.0.1:1/');
    });
    return [caught, unhandled];
  });
  expect(result).toEqual(['TypeError', 'TypeError']);
});

test('não interfere: retornos, corpo e funções nativas', async ({ page, server }) => {
  body(server, '/data', 'text/plain', magnet(1));
  await open(page, server);
  const result = await page.evaluate(async () => {
    const w = window.open('about:blank');
    return {
      open: w === null || typeof w.close === 'function',
      body: await (await fetch('/data')).text(),
      native: [fetch, window.open, XMLHttpRequest.prototype.send, Response.prototype.text].every((f) => String(f).includes('[native code]')),
      names: [fetch.name, window.open.name],
    };
  });
  expect(result).toEqual({ open: true, body: magnet(1), native: true, names: ['fetch', 'open'] });
});

test('não interfere: stream sem fim resolve e não é inspecionado', async ({ page, server, numbers }) => {
  server.route('/sse', (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${magnet(1)}\n\n`);
  });
  await open(page, server);
  const status = await page.evaluate(() => fetch('/sse').then((r) => r.status));
  expect(status).toBe(200);
  await page.waitForTimeout(700);
  expect(await numbers(page)()).toEqual([]);
});

test('não interfere: resposta de 5 MB chega inteira e não é inspecionada', async ({ page, server, numbers }) => {
  const big = `${magnet(1)} ${'x'.repeat(5 * 1024 * 1024)}`;
  body(server, '/big', 'text/plain', big);
  await open(page, server);
  expect(await page.evaluate(() => fetch('/big').then((r) => r.text()).then((t) => t.length))).toBe(big.length);
  await page.waitForTimeout(700);
  expect(await numbers(page)()).toEqual([]);
});

test('não interfere: resposta em partes, sem content-length, acima do limite é abandonada', async ({ page, server, numbers }) => {
  const part = 'x'.repeat(1024 * 1024);
  server.route('/chunked', (req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.write(`${magnet(1)} `);
    for (let i = 0; i < 4; i++) res.write(part);
    res.end();
  });
  await open(page, server);
  const length = await page.evaluate(() => fetch('/chunked').then((r) => r.text()).then((t) => t.length));
  expect(length).toBe(magnet(1).length + 1 + 4 * part.length);
  await page.waitForTimeout(700);
  expect(await numbers(page)()).toEqual([]);
});
