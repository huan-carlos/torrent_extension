const fs = require('node:fs');
const path = require('node:path');
const { test, expect, magnet } = require('./fixtures');

const HEAD = `<!doctype html><meta charset="utf-8">
<script>window.M = (n) => 'magnet:?xt=urn:btih:' + String(n).padStart(40, '0');</script>`;

async function open(page, server, html = '') {
  server.route('/', HEAD + html);
  await page.goto(server.url + '/');
  await page.waitForTimeout(300);
}

function body(server, p, type, content) {
  server.route(p, (req, res) => { res.writeHead(200, { 'content-type': type }); res.end(content); });
}

test('stream de texto cancelado pela página fecha a conexão', async ({ page, server }) => {
  let closed = 0;
  server.route('/stream', (req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.write('a');
    res.on('close', () => closed++);
  });
  await open(page, server);
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) {
      const response = await fetch('/stream');
      const reader = response.body.getReader();
      await reader.read();
      await reader.cancel();
    }
  });
  await expect.poll(() => closed, { timeout: 1500 }).toBe(3);
});

test('texto ao redor não entra no link copiado', async ({ page, server, linksOfTab }) => {
  await open(page, server, `<p>${magnet(1, '&dn=Ubuntu')} copie este link e cole no cliente.\n Tamanho 3GB</p>
    <a href="${magnet(1, '&dn=Ubuntu')}" title="${magnet(1, '&dn=Ubuntu')} clique para baixar">x</a>`);
  await page.waitForTimeout(500);
  expect((await linksOfTab(page)).map((l) => l.uri)).toEqual([magnet(1, '&dn=Ubuntu')]);
});

test('link já conhecido, buscado de novo logo após a troca de rota', async ({ page, server, numbers }) => {
  body(server, '/data', 'text/plain', magnet(1));
  await open(page, server);
  await page.evaluate(() => fetch('/data').then((r) => r.text()));
  await expect.poll(numbers(page)).toEqual([1]);
  await page.waitForTimeout(2500);
  await page.evaluate(async () => { history.pushState({}, '', '/detalhe'); await (await fetch('/data')).text(); });
  await page.waitForTimeout(1200);
  expect(await numbers(page)()).toEqual([1]);
});

test('link antigo buscado de novo logo antes da troca de rota', async ({ page, server, numbers }) => {
  body(server, '/data', 'text/plain', magnet(1));
  await open(page, server);
  await page.evaluate(() => fetch('/data').then((r) => r.text()));
  await page.waitForTimeout(2500);
  await page.evaluate(async () => { await (await fetch('/data')).text(); history.pushState({}, '', '/detalhe'); });
  await page.waitForTimeout(1200);
  expect(await numbers(page)()).toEqual([1]);
});

test('voltar pelo cache restaura também o que não está no DOM', async ({ page, server, numbers }) => {
  server.route('/outra', '<p>nada</p>');
  await open(page, server, `<a href="${magnet(2)}">x</a>`);
  await page.evaluate(() => { window.marca = true; document.createElement('input').value = M(1); });
  await expect.poll(numbers(page)).toEqual([1, 2]);
  await page.goto(server.url + '/outra');
  await expect.poll(numbers(page)).toEqual([]);
  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(numbers(page)).toEqual([1, 2]);
  expect(await page.evaluate(() => window.marca)).toBe(true); // veio mesmo do cache
});

test('página grande e profunda não congela', async ({ page, server, numbers }) => {
  await open(page, server);
  const worst = await page.evaluate(async () => {
    let last = performance.now();
    let gap = 0;
    const timer = setInterval(() => { const now = performance.now(); gap = Math.max(gap, now - last); last = now; }, 10);
    const root = document.createElement('div');
    document.body.append(root);
    let deep = root;
    for (let i = 0; i < 400; i++) deep = deep.appendChild(document.createElement('div'));
    // cada nó é inserido já conectado, gerando um registro por nível
    for (let i = 0; i < 20000; i++) deep.appendChild(document.createElement('i'));
    deep.append(M(1));
    await new Promise((r) => setTimeout(r, 4000));
    clearInterval(timer);
    return gap;
  });
  expect(worst).toBeLessThan(600);
  await expect.poll(numbers(page)).toEqual([1]);
});

test('não interfere: substituição de click e dispatchEvent feita pela página continua valendo', async ({ page, server }) => {
  await open(page, server);
  const calls = await page.evaluate(() => {
    let n = 0;
    const click = HTMLElement.prototype.click;
    const dispatch = EventTarget.prototype.dispatchEvent;
    HTMLElement.prototype.click = function () { n++; return click.call(this); };
    document.createElement('a').click();
    EventTarget.prototype.dispatchEvent = function (e) { if (e.type === 'x') n++; return dispatch.call(this, e); };
    document.createElement('a').dispatchEvent(new Event('x'));
    return n;
  });
  expect(calls).toBe(2);
});

test('página de teste manual: cada caso é detectado', async ({ page, server, numbers }) => {
  const dir = path.resolve(__dirname, '../../test-page');
  server.route('/', fs.readFileSync(path.join(dir, 'index.html'), 'utf8'));
  body(server, '/data.json', 'application/json', fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
  await page.goto(server.url + '/');
  await expect.poll(numbers(page)).toEqual([1, 2]);
  for (const button of await page.locator('button[data-caso]').all()) await button.click();
  await expect.poll(numbers(page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});
