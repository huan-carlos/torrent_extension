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
  const MAX_JSON_VALUES = 20000;

  // whole: o texto é o próprio link (URL, campo), não um corpo ou uma frase.
  function emit(value, source = 'dom', whole = source === 'dom') {
    const text = typeof value === 'string' ? value : value instanceof URL ? value.href : null;
    if (!text || !HINT.test(text)) return;
    dispatch.call(doc, new Custom('magnet-detector:found', { detail: stringify({ text, source, whole }) }));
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

  const isLink = (node) => node instanceof HTMLAnchorElement || node instanceof HTMLAreaElement;

  before(window, 'open', (_, [url]) => emit(url));
  // Envolve o método onde ele é definido: assim substituições feitas pela página continuam valendo.
  before(HTMLElement.prototype, 'click', (self) => isLink(self) && emit(self.href));
  before(EventTarget.prototype, 'dispatchEvent', (self, [event]) => isLink(self) && event?.type === 'click' && emit(self.href));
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

  // Percorre um JSON já interpretado sem serializá-lo, com orçamento fixo.
  function emitJson(value) {
    const stack = [value];
    for (let seen = 0; stack.length && seen < MAX_JSON_VALUES; seen++) {
      const item = stack.pop();
      if (typeof item === 'string') {
        if (item.length <= MAX_BODY) emit(item, 'network');
      } else if (item && typeof item === 'object') {
        for (const key in item) {
          stack.push(item[key]);
          if (stack.length >= MAX_JSON_VALUES) break;
        }
      }
    }
  }

  function emitText(text) {
    if (typeof text === 'string' && text.length <= MAX_BODY) emit(text, 'network');
  }

  // Inspeciona só o que a própria página lê. Copiar o corpo manteria a conexão
  // aberta depois de a página cancelar um stream.
  function tap(method, inspect) {
    const original = window.Response?.prototype[method];
    if (!original) return;
    Response.prototype[method] = wrap(original, (target, self, args) =>
      // Encadeado: se a página não tratar a rejeição, o aviso continua aparecendo.
      Reflect.apply(target, self, args).then((result) => {
        safely(() => inspect(result, self));
        return result;
      }));
  }
  tap('json', emitJson);
  tap('text', (text, response) => {
    const type = response.headers.get('content-type') || '';
    if (!type || TEXT_TYPE.test(type)) emitText(text);
  });

  function onXhrLoad(event) {
    safely(() => {
      const type = this.getResponseHeader('content-type') || '';
      if ((type && !TEXT_TYPE.test(type)) || event.loaded > MAX_BODY) return;
      if (this.responseType === '' || this.responseType === 'text') emitText(this.responseText);
      else if (this.responseType === 'json') emitJson(this.response);
    });
  }
  const watched = new WeakSet();
  before(XMLHttpRequest.prototype, 'send', (xhr) => {
    if (watched.has(xhr)) return;
    watched.add(xhr);
    xhr.addEventListener('load', onXhrLoad);
  });
})();
