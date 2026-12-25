// Service worker: mantém a lista de cada aba e o número no ícone.
importScripts('extractor.js', 'state.js');

const { parseMagnet } = MagnetExtractor;
const { empty, addLinks, sameDocumentChange } = MagnetState;
const key = (tabId) => `tab:${tabId}`;

// Uma única fila: leituras e escritas concorrentes perderiam links.
let queue = Promise.resolve();
const enqueue = (task) => (queue = queue.then(task).catch((e) => console.error(e)));

async function load(tabId) {
  return (await chrome.storage.session.get(key(tabId)))[key(tabId)];
}

async function save(tabId, state) {
  await chrome.storage.session.set({ [key(tabId)]: state });
  await chrome.action.setBadgeText({ tabId, text: state.links.length ? String(state.links.length) : '' });
}

function add(tabId, links, url) {
  return enqueue(async () => {
    const state = (await load(tabId)) ?? empty(url);
    await save(tabId, addLinks(state, links, Date.now()));
  });
}

// O que chega das páginas não é confiável: revalida cada link.
function sanitize(link) {
  const magnet = parseMagnet(link?.uri);
  if (!magnet) return null;
  const name = magnet.name ?? (typeof link.name === 'string' ? link.name.slice(0, 300) : null);
  return { ...magnet, name, source: link.source === 'network' ? 'network' : 'dom' };
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!sender.tab || message?.type !== 'links' || !Array.isArray(message.links)) return;
  const links = message.links.map(sanitize).filter(Boolean);
  if (links.length) add(sender.tab.id, links, sender.tab.url);
});

// Download que o servidor redireciona para magnet: nunca aparece na página.
chrome.webRequest.onBeforeRedirect.addListener(({ tabId, redirectUrl, initiator }) => {
  if (tabId < 0) return;
  const link = sanitize({ uri: redirectUrl, source: 'network' });
  if (link) add(tabId, [link], initiator ?? '');
}, { urls: ['<all_urls>'] });

chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url }) => {
  if (frameId === 0) enqueue(() => save(tabId, empty(url)));
});

function onSameDocument({ tabId, frameId, url }) {
  if (frameId !== 0) return;
  enqueue(async () => {
    const state = await load(tabId);
    const next = state ? sameDocumentChange(state, url, Date.now()) : empty(url);
    if (!next) return;
    await save(tabId, next);
    // Dá tempo de a página desenhar a tela nova antes de varrer de novo.
    setTimeout(() => chrome.tabs.sendMessage(tabId, { type: 'rescan' }).catch(() => {}), 500);
  });
}
chrome.webNavigation.onHistoryStateUpdated.addListener(onSameDocument);
chrome.webNavigation.onReferenceFragmentUpdated.addListener(onSameDocument);

chrome.tabs.onRemoved.addListener((tabId) => enqueue(() => chrome.storage.session.remove(key(tabId))));
