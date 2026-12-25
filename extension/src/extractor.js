// Extração pura de links magnet. Script clássico: usado pelo content script, pelo service worker e pelos testes.
(() => {
  const MAX_URI = 32768;
  const CANDIDATE = /magnet(?::|%3a)[^\s"'<>`\\]+/gi;
  const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', colon: ':', quest: '?', equals: '=' };

  // Desfaz as codificações comuns em HTML, JSON e JavaScript.
  function unescapeText(text) {
    return text
      .replace(/\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_, u, x) => String.fromCharCode(parseInt(u || x, 16)))
      .replace(/\\\//g, '/')
      .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (all, dec, hex, name) => {
        if (name) return ENTITIES[name.toLowerCase()] ?? all;
        const code = parseInt(dec || hex, dec ? 10 : 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : all;
      });
  }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch { return s; }
  }

  function base32ToHex(s) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = '';
    for (const c of s.toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
    return bits.match(/.{4}/g).map((n) => parseInt(n, 2).toString(16)).join('');
  }

  function hashOf(xt) {
    let m;
    if ((m = /^urn:btih:([0-9a-f]{40})$/i.exec(xt))) return `btih:${m[1].toLowerCase()}`;
    if ((m = /^urn:btih:([a-z2-7]{32})$/i.exec(xt))) return `btih:${base32ToHex(m[1])}`;
    if ((m = /^urn:btmh:(1220[0-9a-f]{64})$/i.exec(xt))) return `btmh:${m[1].toLowerCase()}`;
    return null;
  }

  function parseMagnet(value) {
    const uri = String(value).trim();
    if (uri.length > MAX_URI || !/^magnet:\?/i.test(uri)) return null;
    let hash = null;
    let name = null;
    for (const pair of uri.slice(uri.indexOf('?') + 1).split('&')) {
      const eq = pair.indexOf('=');
      if (eq < 0) continue;
      const key = pair.slice(0, eq).toLowerCase();
      const raw = pair.slice(eq + 1);
      if (/^xt(\.\d+)?$/.test(key)) hash ||= hashOf(safeDecode(raw));
      else if (key === 'dn') name ||= safeDecode(raw.replace(/\+/g, ' ')).trim() || null;
    }
    return hash ? { hash, uri, name } : null;
  }

  // Remove a pontuação da frase que cerca o link, preservando parênteses balanceados.
  function trimPunctuation(uri) {
    const openers = { ')': '(', ']': '[', '}': '{' };
    for (;;) {
      const last = uri.at(-1);
      const unbalanced = openers[last] && uri.split(last).length > uri.split(openers[last]).length;
      if (!unbalanced && !'.,;:!'.includes(last)) return uri;
      uri = uri.slice(0, -1);
    }
  }

  function extractMagnets(text) {
    const found = new Map();
    for (let [candidate] of unescapeText(String(text)).matchAll(CANDIDATE)) {
      if (/^magnet%3a/i.test(candidate)) candidate = safeDecode(candidate);
      const magnet = parseMagnet(trimPunctuation(candidate));
      if (magnet && !found.has(magnet.hash)) found.set(magnet.hash, magnet);
    }
    return [...found.values()];
  }

  const api = { parseMagnet, extractMagnets };
  globalThis.MagnetExtractor = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
