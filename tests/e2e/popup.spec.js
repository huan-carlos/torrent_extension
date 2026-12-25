const { test, expect, magnet } = require('./fixtures');

async function setup({ page, context, worker, server }, html) {
  server.route('/', `<!doctype html><meta charset="utf-8">${html}`);
  await page.goto(server.url + '/');
  const tabId = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url).id, page.url());
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup/popup.html?tab=${tabId}`);
  return popup;
}

test('sem links', async ({ page, context, worker, server }) => {
  const popup = await setup({ page, context, worker, server }, '<p>nada</p>');
  await expect(popup.locator('h1')).toHaveText('Nenhum link magnet encontrado nesta página');
  await expect(popup.locator('li')).toHaveCount(0);
});

test('um link no singular; sem nome mostra o hash', async ({ page, context, worker, server }) => {
  const popup = await setup({ page, context, worker, server }, `<p>${magnet(1)}</p>`);
  await expect(popup.locator('h1')).toHaveText('1 link magnet nesta página');
  await expect(popup.locator('.name')).toHaveText('1'.padStart(40, '0'));
});

test('dois links, copiar, atualização ao vivo e número no ícone', async ({ page, context, worker, server }) => {
  const popup = await setup({ page, context, worker, server },
    `<a href="${magnet(1, '&dn=Ubuntu')}">a</a><a href="${magnet(2, '&dn=Debian')}">b</a>`);
  await expect(popup.locator('h1')).toHaveText('2 links magnet nesta página');
  await expect(popup.locator('.name')).toHaveText(['Ubuntu', 'Debian']);
  await expect(popup.getByRole('button', { name: 'Copiar' })).toHaveCount(2);

  await popup.getByRole('button', { name: 'Copiar' }).first().click();
  await expect(popup.getByRole('button', { name: 'Copiado!' })).toHaveCount(1);
  await context.grantPermissions(['clipboard-read'], { origin: server.url });
  await page.bringToFront();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(magnet(1, '&dn=Ubuntu'));
  await expect(popup.getByRole('button', { name: 'Copiar' })).toHaveCount(2, { timeout: 3000 });

  await page.evaluate((m) => document.body.insertAdjacentHTML('beforeend', `<a href="${m}">c</a>`), magnet(3, '&dn=Fedora'));
  await expect(popup.locator('h1')).toHaveText('3 links magnet nesta página');
  const badge = () => worker.evaluate(async (url) =>
    chrome.action.getBadgeText({ tabId: (await chrome.tabs.query({})).find((t) => t.url === url).id }), page.url());
  await expect.poll(badge).toBe('3');
});

test('nome malicioso aparece como texto', async ({ page, context, worker, server }) => {
  const dn = encodeURIComponent('<img src=x onerror=alert(1)>');
  const popup = await setup({ page, context, worker, server }, `<a href="${magnet(1, '&dn=' + dn)}">x</a>`);
  await expect(popup.locator('.name')).toHaveText('<img src=x onerror=alert(1)>');
  await expect(popup.locator('img')).toHaveCount(0);
});
