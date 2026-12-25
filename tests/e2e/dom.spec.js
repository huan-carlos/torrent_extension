const { test, expect, magnet } = require('./fixtures');

async function open(page, server, html, p = '/') {
  server.route(p, `<!doctype html><meta charset="utf-8">${html}`);
  await page.goto(server.url + p);
}

test('estático: href, texto, data-*, onclick, script e meta', async ({ page, server, numbers, linksOfTab }) => {
  await open(page, server, `
    <meta http-equiv="refresh" content="300;url=${magnet(1)}">
    <a href="${magnet(2, '&dn=Com Espaço')}">x</a>
    <p>copie: ${magnet(3)}</p>
    <div data-link="${magnet(4)}"></div>
    <button onclick="location.href='${magnet(5)}'">b</button>
    <script>const u = "${magnet(6)}";</script>`);
  await expect.poll(numbers(page)).toEqual([1, 2, 3, 4, 5, 6]);
  const two = (await linksOfTab(page)).find((l) => l.hash.endsWith('2'));
  expect(two.name).toBe('Com Espaço');
  expect(two.uri).toBe(magnet(2, '&dn=Com Espaço'));
});

test('nome vem do texto do link quando não há dn', async ({ page, server, linksOfTab }) => {
  await open(page, server, `<a href="${magnet(1)}">  Debian netinst </a>`);
  await expect.poll(async () => (await linksOfTab(page))[0]?.name).toBe('Debian netinst');
});

test('injetado depois: nó, atributo, texto e nó removido no mesmo tick', async ({ page, server, numbers }) => {
  await open(page, server, `<a id="a" href="#">x</a><p id="p">nada</p>`);
  await page.waitForTimeout(300);
  await page.evaluate((m) => {
    const d = document.createElement('div');
    d.innerHTML = `<a href="${m[0]}">n</a>`;
    document.body.appendChild(d);
    document.getElementById('a').href = m[1];
    document.getElementById('p').firstChild.data = m[2];
    const gone = document.createElement('span');
    gone.textContent = m[3];
    document.body.appendChild(gone);
    gone.remove();
  }, [magnet(1), magnet(2), magnet(3), magnet(4)]);
  await expect.poll(numbers(page)).toEqual([1, 2, 3, 4]);
});

test('valor de campo, template, shadow DOM aberto, iframe e srcdoc', async ({ page, server, numbers }) => {
  server.route('/frame', `<a href="${magnet(3)}">f</a>`);
  await open(page, server, `
    <input value="${magnet(1)}">
    <div id="h"></div>
    <script>document.getElementById('h').attachShadow({mode:'open'}).innerHTML = '<a href="' + 'magnet:?xt=urn:btih:' + '2'.padStart(40,'0') + '">s</a>';</script>
    <iframe src="/frame"></iframe>
    <iframe srcdoc="<a href='${magnet(4)}'>d</a>"></iframe>
    <template><a href="${magnet(5)}">t</a></template>`);
  await expect.poll(numbers(page)).toEqual([1, 2, 3, 4, 5]);
});

test('voltar pelo histórico mostra os links de novo', async ({ page, server, numbers }) => {
  server.route('/outra', '<p>sem nada</p>');
  await open(page, server, `<a href="${magnet(1)}">x</a>`);
  await expect.poll(numbers(page)).toEqual([1]);
  await page.goto(server.url + '/outra');
  await expect.poll(numbers(page)).toEqual([]);
  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(numbers(page)).toEqual([1]);
});

test('página agitada continua responsiva e envia o link uma vez', async ({ page, server, numbers }) => {
  await open(page, server, `<div id="big"></div><script>
    big.innerHTML = '<i>x</i>'.repeat(20000);
    setInterval(() => { big.firstElementChild.setAttribute('data-u', '${magnet(1)}'); big.append(document.createElement('b')); }, 10);
  </script>`);
  await expect.poll(numbers(page)).toEqual([1]);
  await page.waitForTimeout(1000);
  const delay = await page.evaluate(() => new Promise((done) => { const t = performance.now(); setTimeout(() => done(performance.now() - t), 0); }));
  expect(delay).toBeLessThan(500);
});

test('pushState zera e varre de novo; âncora não zera', async ({ page, server, numbers }) => {
  await open(page, server, `<div id="app"><a href="${magnet(1)}">x</a></div><footer><a href="${magnet(9)}">fixo</a></footer>`);
  await expect.poll(numbers(page)).toEqual([1, 9]);
  await page.evaluate((m) => {
    history.pushState({}, '', '/filme/2');
    document.getElementById('app').innerHTML = `<a href="${m}">y</a>`;
  }, magnet(2));
  await expect.poll(numbers(page)).toEqual([2, 9]);
  await page.evaluate(() => { location.hash = 'comentarios'; document.getElementById('app').innerHTML = ''; });
  await page.waitForTimeout(1000);
  expect(await numbers(page)()).toEqual([2, 9]);
});

test('shadow DOM aninhado continua na lista depois de uma troca de rota', async ({ page, server, numbers }) => {
  await open(page, server, `<div id="h"></div><script>
    const a = h.attachShadow({mode:'open'}); a.innerHTML = '<div></div>';
    a.firstChild.attachShadow({mode:'open'}).innerHTML = '<a href="magnet:?xt=urn:btih:' + '1'.padStart(40,'0') + '">s</a>';
  </script>`);
  await expect.poll(numbers(page)).toEqual([1]);
  await page.evaluate(() => history.pushState({}, '', '/outra-rota'));
  await page.waitForTimeout(1200);
  expect(await numbers(page)()).toEqual([1]);
});
