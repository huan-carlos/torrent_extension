// Lista os links da aba ativa e copia. Todo texto vindo da página entra por textContent.
(async () => {
  const param = new URLSearchParams(location.search).get('tab');
  const tabId = param ? Number(param) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id;
  const key = `tab:${tabId}`;
  const title = document.querySelector('h1');
  const list = document.querySelector('ul');
  const rows = new Map();

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function createRow() {
    const row = { li: element('li', '', ''), name: element('span', 'name', ''), uri: element('span', 'uri', '') };
    const button = element('button', '', 'Copiar');
    let timer;
    button.addEventListener('click', async () => {
      await navigator.clipboard.writeText(row.link.uri);
      button.textContent = 'Copiado!';
      clearTimeout(timer);
      timer = setTimeout(() => (button.textContent = 'Copiar'), 1500);
    });
    row.li.append(row.name, row.uri, button);
    return row;
  }

  // Reaproveita as linhas: atualizar a lista não pode tirar o botão de baixo do cursor.
  function render(links) {
    title.textContent = links.length === 0
      ? 'Nenhum link magnet encontrado nesta página'
      : `${links.length} ${links.length === 1 ? 'link' : 'links'} magnet nesta página`;
    const current = new Set(links.map((l) => l.hash));
    for (const [hash, row] of rows) {
      if (!current.has(hash)) { row.li.remove(); rows.delete(hash); }
    }
    for (const link of links) {
      let row = rows.get(link.hash);
      if (!row) {
        row = createRow();
        rows.set(link.hash, row);
        list.append(row.li);
      }
      row.link = link;
      row.name.textContent = link.name ?? link.hash.slice(link.hash.indexOf(':') + 1);
      row.uri.textContent = link.uri;
      row.li.title = link.uri;
    }
  }

  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes[key]) render(changes[key].newValue?.links ?? []);
  });
  render((await chrome.storage.session.get(key))[key]?.links ?? []);
})();
