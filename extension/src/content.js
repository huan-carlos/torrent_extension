// Mundo isolado: varre o DOM, observa mudanças e envia os links ao service worker.
(() => {
  const { parseMagnet, extractMagnets } = MagnetExtractor;
  const BATCH_MS = 100;
  const sent = new Set();
  const observed = new WeakSet();
  let records = [];
  let scheduled = false;
  let found = [];

  function collect(magnet, source) {
    const id = `${magnet.uri}|${magnet.name ? 1 : 0}`;
    if (sent.has(id)) return;
    sent.add(id);
    found.push({ ...magnet, source });
  }

  function flush() {
    if (!found.length) return;
    const links = found;
    found = [];
    try {
      chrome.runtime.sendMessage({ type: 'links', links }).catch(() => {});
    } catch {
      // Extensão recarregada: este script ficou órfão.
    }
  }

  // Um valor que é o próprio magnet vai inteiro, para preservar espaços no nome.
  function scanString(value, source = 'dom', label = null) {
    if (!value || !/magnet/i.test(value)) return;
    const whole = /^\s*magnet:\?/i.test(value) && !/magnet:.*magnet:/is.test(value) && parseMagnet(value);
    for (const magnet of whole ? [whole] : extractMagnets(value)) {
      collect({ ...magnet, name: magnet.name ?? label }, source);
    }
  }

  function linkLabel(element) {
    if (element.localName !== 'a' && element.localName !== 'area') return null;
    const text = (element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    return text && !/magnet:/i.test(text) ? text : null;
  }

  function scanAttribute(element, value) {
    if (value && /magnet/i.test(value)) scanString(value, 'dom', linkLabel(element));
  }

  function scanNode(node) {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.COMMENT_NODE) return scanString(node.nodeValue);
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    for (const attribute of node.attributes) scanAttribute(node, attribute.value);
    if (node.localName === 'input' || node.localName === 'textarea') scanString(node.value);
    if (node.localName === 'template' && node.content) scanTree(node.content);
    if (node.shadowRoot) watch(node.shadowRoot);
  }

  function scanTree(root) {
    scanNode(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
    while (walker.nextNode()) scanNode(walker.currentNode);
  }

  // Os registros guardam os nós, então o que já foi removido ainda é lido.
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
        scanAttribute(record.target, record.oldValue);
        scanAttribute(record.target, record.target.getAttribute(record.attributeName));
      }
    }
    nodes.forEach(scanTree);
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
    scanTree(root);
  }

  function scanAll() {
    scanTree(document);
    flush();
  }

  function rescan() {
    sent.clear();
    scanAll();
  }

  document.addEventListener('magnet-detector:found', (event) => {
    try {
      const { text, source } = JSON.parse(event.detail);
      scanString(String(text), source === 'network' ? 'network' : 'dom');
      flush();
    } catch {
      // Evento forjado ou malformado.
    }
  });
  document.addEventListener('magnet-detector:shadow', (event) => {
    const root = event.composedPath()[0]?.shadowRoot;
    if (root) watch(root);
    flush();
  });

  watch(document);
  flush();
  document.addEventListener('DOMContentLoaded', scanAll);
  window.addEventListener('load', scanAll);
  window.addEventListener('pageshow', (event) => event.persisted && rescan());
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'rescan') rescan();
  });
})();
