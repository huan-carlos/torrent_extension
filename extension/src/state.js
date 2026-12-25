// Regras puras da lista de links de uma aba.
(() => {
  const MAX_LINKS = 500;
  const CARRY_MS = 2000;

  const empty = (url) => ({ url, links: [] });

  function addLinks(state, links, now) {
    const byHash = new Map(state.links.map((l) => [l.hash, l]));
    for (const { hash, uri, name, source } of links) {
      const known = byHash.get(hash);
      if (known) {
        // Uma leitura mais completa da mesma URI substitui a truncada.
        const longer = uri.length > known.uri.length && uri.startsWith(known.uri);
        // Visto de novo na rede: conta como recente para a regra de troca de rota.
        const fresh = source === 'network' ? { source, seenAt: now } : null;
        byHash.set(hash, { ...known, ...fresh, uri: longer ? uri : known.uri, name: known.name || name });
      } else if (byHash.size < MAX_LINKS) {
        byHash.set(hash, { hash, uri, name, source, seenAt: now });
      }
    }
    return { url: state.url, links: [...byHash.values()] };
  }

  // O fragmento só conta quando é uma rota (#/ ou #!).
  function urlKey(url) {
    const at = url.indexOf('#');
    if (at < 0 || /^#[/!]/.test(url.slice(at))) return url;
    return url.slice(0, at);
  }

  // Respostas de rede recentes pertencem à tela nova: muitos sites buscam antes de trocar o endereço.
  function sameDocumentChange(state, url, now) {
    if (urlKey(url) === urlKey(state.url)) return null;
    return { url, links: state.links.filter((l) => l.source === 'network' && now - l.seenAt <= CARRY_MS) };
  }

  const api = { empty, addLinks, urlKey, sameDocumentChange };
  globalThis.MagnetState = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
