// Mundo MAIN: observa o que os scripts da página fazem. Sempre passivo, sem globais.
(() => {
  const MAX_BODY = 2 * 1024 * 1024;
  const HINT = /magnet(:|%3a|\\u003a|&#)/i;
  const TEXT_TYPE = /^(text\/(?!event-stream)|application\/([\w.+-]*\+)?(json|xml|javascript|ecmascript|x-javascript))/i;

  // Referências guardadas antes de a página poder substituí-las.
  const doc = document;
  const dispatch = EventTarget.prototype.dispatchEvent;
  const Custom = CustomEvent;
  const stringify = JSON.stringify;

  function emit(value, source = 'dom') {
    const text = typeof value === 'string' ? value : value instanceof URL ? value.href : null;
    if (!text || !HINT.test(text)) return;
    dispatch.call(doc, new Custom('magnet-detector:found', { detail: stringify({ text, source }) }));
  }

  // Erro na inspeção nunca chega à página.
  const safely = (fn) => { try { fn(); } catch {} };

  // Proxy mantém name, length e "[native code]" da função original.
  const wrap = (fn, apply) => new Proxy(fn, { apply });

  function before(object, method, inspect) {
    const original = object?.[method];
    if (typeof original !== 'function') return;
    object[method] = wrap(original, (target, self, args) => {
      safely(() => inspect(self, args));
      return Reflect.apply(target, self, args);
    });
  }

  before(window, 'open', (_, [url]) => emit(url));
  for (const Anchor of [HTMLAnchorElement, HTMLAreaElement]) {
    before(Anchor.prototype, 'click', (self) => emit(self.href));
    before(Anchor.prototype, 'dispatchEvent', (self, [event]) => event?.type === 'click' && emit(self.href));
  }
  for (const method of ['submit', 'requestSubmit']) {
    before(HTMLFormElement.prototype, method, (self) => emit(self.getAttribute('action')));
  }
  before(window.Clipboard?.prototype, 'writeText', (_, [text]) => emit(text));

  for (const Field of [HTMLInputElement, HTMLTextAreaElement]) {
    const value = Object.getOwnPropertyDescriptor(Field.prototype, 'value');
    Object.defineProperty(Field.prototype, 'value', {
      ...value,
      set: wrap(value.set, (target, self, args) => {
        safely(() => emit(args[0]));
        return Reflect.apply(target, self, args);
      }),
    });
  }

  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = wrap(attachShadow, (target, host, args) => {
    const root = Reflect.apply(target, host, args);
    safely(() => dispatch.call(host, new Custom('magnet-detector:shadow', { bubbles: true, composed: true })));
    return root;
  });

  window.navigation?.addEventListener('navigate', (event) => safely(() => emit(event.destination.url)));

  // Lê uma cópia do corpo até o limite; acima dele, desiste sem inspecionar.
  async function inspectResponse(response) {
    const type = response.headers.get('content-type') || '';
    if (!TEXT_TYPE.test(type) || Number(response.headers.get('content-length')) > MAX_BODY || !response.body) return;
    const reader = response.clone().body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) return reader.cancel();
      text += decoder.decode(value, { stream: true });
    }
    emit(text + decoder.decode(), 'network');
  }

  if (window.fetch) {
    window.fetch = wrap(window.fetch, (target, self, args) =>
      // Encadeado: se a página não tratar a rejeição, o aviso continua aparecendo.
      Reflect.apply(target, self, args).then((response) => {
        inspectResponse(response).catch(() => {});
        return response;
      }));
  }

  function onXhrLoad() {
    safely(() => {
      const type = this.getResponseHeader('content-type') || '';
      if (type && !TEXT_TYPE.test(type)) return;
      let text = null;
      if (this.responseType === '' || this.responseType === 'text') text = this.responseText;
      else if (this.responseType === 'json') text = stringify(this.response);
      if (text && text.length <= MAX_BODY) emit(text, 'network');
    });
  }
  const watched = new WeakSet();
  before(XMLHttpRequest.prototype, 'send', (xhr) => {
    if (watched.has(xhr)) return;
    watched.add(xhr);
    xhr.addEventListener('load', onXhrLoad);
  });
})();
