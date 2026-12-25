// Mundo isolado: varre o DOM, observa mudanças e envia os links ao service worker.
(() => {
  const { parseMagnet, extractMagnets } = MagnetExtractor;
  const BATCH_MS = 100;
  const SLICE_MS = 10;
  const MAX_KEPT = 500;
  const RECENT_MS = 2500;
  const PROSE_ATTRIBUTE = /^(title|alt|placeholder|aria-)/;
  const sent = new Set();
  const kept = new Map(); // o que já foi achado nesta tela, para reenviar ao voltar pelo cache
  const observed = new WeakSet();
  const roots = new Set();
  let stack = [];
  let pumping = false;
  let records = [];
  let scheduled = false;
  let found = [];

  function collect(magnet, source) {
    const id = `${magnet.uri}|${magnet.name ? 1 : 0}`;
    // Rede sempre é reenviada: o service worker precisa saber que o link é atual.
    if (source === 'dom' && sent.has(id)) return;
    sent.add(id);
    const link = { ...magnet, source };
    if (kept.has(id) || kept.size < MAX_KEPT) kept.set(id, { link, at: Date.now() });
    found.push(link);
  }

  function send(links) {
    if (!links.length) return;
    try {
      chrome.runtime.sendMessage({ type: 'links', links }).catch(() => {});
    } catch {
      // Extensão recarregada: este script ficou órfão.
    }
  }

  function flush() {
    const links = found;
    found = [];
    send(links);
  }

  // Só um valor que é o próprio link (href, campo, argumento) vai inteiro, preservando
  // espaços no nome. Em texto corrido o link termina no primeiro espaço.
  function scanString(value, { source = 'dom', label = null, whole = false } = {}) {
    if (!value || !/magnet/i.test(value)) return;
    const exact = whole && /^\s*magnet:\?[^\r\n<>"]*$/i.test(value.trimEnd())
      && !/magnet:.*magnet:/i.test(value) && parseMagnet(value);
    for (const magnet of exact ? [exact] : extractMagnets(value)) {
      collect({ ...magnet, name: magnet.name ?? label }, source);
    }
  }

  function linkLabel(element) {
    if (element.localName !== 'a' && element.localName !== 'area') return null;
    const text = (element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    return text && !/magnet:/i.test(text) ? text : null;
  }

  function scanAttribute(element, name, value) {
    if (value && /magnet/i.test(value)) {
      scanString(value, { label: linkLabel(element), whole: !PROSE_ATTRIBUTE.test(name) });
    }
  }

  function scanNode(node) {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.COMMENT_NODE) return scanString(node.nodeValue);
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    for (const { name, value } of node.attributes) scanAttribute(node, name, value);
    if (node.localName === 'input' || node.localName === 'textarea') scanString(node.value, { whole: true });
    if (node.localName === 'template' && node.content) enqueue(node.content);
    if (node.shadowRoot) watch(node.shadowRoot);
  }

  function enqueue(root) {
    roots.add(root);
    if (!pumping) {
      pumping = true;
      setTimeout(pump, 0);
    }
  }

  // Varre em fatias curtas para não travar a página. A pilha guarda os nós,
  // então um trecho removido no meio da varredura ainda é lido.
  function pump() {
    const end = performance.now() + SLICE_MS;
    let count = 0;
    for (;;) {
      if (!stack.length) {
        const [root] = roots;
        if (!root) break;
        roots.delete(root);
        stack.push(root);
      }
      const node = stack.pop();
      scanNode(node);
      for (let child = node.lastChild; child; child = child.previousSibling) stack.push(child);
      if (++count % 50 === 0 && performance.now() > end) break;
    }
    flush();
    pumping = stack.length > 0 || roots.size > 0;
    if (pumping) setTimeout(pump, 0);
  }

  // Um nó cujo ancestral está no mesmo lote já será varrido junto com ele.
  function covered(node, nodes) {
    for (let parent = node.parentNode; parent; parent = parent.parentNode) {
      if (nodes.has(parent)) return true;
    }
    return false;
  }

  function processRecords() {
    scheduled = false;
    const batch = records;
    records = [];
    const nodes = new Set();
    for (const record of batch) {
      if (record.type === 'childList') record.addedNodes.forEach((n) => nodes.add(n));
      else if (record.type === 'characterData') {
        scanString(record.oldValue);
        nodes.add(record.target);
      } else {
        const name = record.attributeName;
        scanAttribute(record.target, name, record.oldValue);
        scanAttribute(record.target, name, record.target.getAttribute(name));
      }
    }
    for (const node of nodes) {
      if (!covered(node, nodes)) enqueue(node);
    }
    flush();
  }

  const observer = new MutationObserver((batch) => {
    for (const record of batch) records.push(record);
    if (!scheduled) {
      scheduled = true;
      setTimeout(processRecords, BATCH_MS);
    }
  });

  function watch(root) {
    if (!observed.has(root)) {
      observed.add(root);
      observer.observe(root, {
        subtree: true, childList: true, attributes: true, characterData: true,
        attributeOldValue: true, characterDataOldValue: true,
      });
    }
    enqueue(root);
  }

  // Troca de rota: esquece a tela antiga, menos as respostas de rede recentes.
  function rescan() {
    sent.clear();
    for (const [id, { link, at }] of kept) {
      if (link.source !== 'network' || Date.now() - at > RECENT_MS) kept.delete(id);
    }
    enqueue(document);
  }

  document.addEventListener('magnet-detector:found', (event) => {
    try {
      const { text, source, whole } = JSON.parse(event.detail);
      scanString(String(text), { source: source === 'network' ? 'network' : 'dom', whole: whole === true });
      flush();
    } catch {
      // Evento forjado ou malformado.
    }
  });
  document.addEventListener('magnet-detector:shadow', (event) => {
    const root = event.composedPath()[0]?.shadowRoot;
    if (root) watch(root);
  });

  watch(document);
  document.addEventListener('DOMContentLoaded', () => enqueue(document));
  window.addEventListener('load', () => enqueue(document));
  // Voltou do cache: a lista da aba foi zerada, então reenvia tudo desta tela.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    send([...kept.values()].map((entry) => entry.link));
    enqueue(document);
  });
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'rescan') rescan();
  });
})();
