const { test } = require('node:test');
const assert = require('node:assert/strict');
const { empty, addLinks, urlKey, sameDocumentChange } = require('../../extension/src/state.js');

test('dedupe e preenchimento de nome', () => {
  let s = addLinks(empty('https://a/'), [{ hash: 'h', uri: 'u', name: null, source: 'dom' }], 1);
  s = addLinks(s, [{ hash: 'h', uri: 'u2', name: 'N', source: 'dom' }], 2);
  assert.equal(s.links.length, 1);
  assert.equal(s.links[0].name, 'N');
  assert.equal(s.links[0].seenAt, 1);
});
test('urlKey', () => {
  assert.equal(urlKey('https://a/x#comentarios'), urlKey('https://a/x'));
  assert.notEqual(urlKey('https://a/#/filme/1'), urlKey('https://a/#/filme/2'));
  assert.notEqual(urlKey('https://a/#!/1'), urlKey('https://a/#!/2'));
  assert.notEqual(urlKey('https://a/?p=1'), urlKey('https://a/?p=2'));
});
test('troca sem recarregar', () => {
  const s = { url: 'https://a/1', links: [
    { hash: 'velho', source: 'dom', seenAt: 9500 },
    { hash: 'net', source: 'network', seenAt: 9000 },
    { hash: 'netVelho', source: 'network', seenAt: 1000 }] };
  assert.equal(sameDocumentChange(s, 'https://a/1#x', 10000), null);
  const next = sameDocumentChange(s, 'https://a/2', 10000);
  assert.equal(next.url, 'https://a/2');
  assert.deepEqual(next.links.map((l) => l.hash), ['net']);
});
test('limite de 500', () => {
  const many = Array.from({ length: 600 }, (_, i) => ({ hash: `h${i}`, uri: 'u', name: null, source: 'dom' }));
  assert.equal(addLinks(empty('https://a/'), many, 1).links.length, 500);
});
test('versão mais completa da mesma URI substitui a truncada', () => {
  let s = addLinks(empty('https://a/'), [{ hash: 'h', uri: 'magnet:?a', name: null, source: 'dom' }], 1);
  s = addLinks(s, [{ hash: 'h', uri: 'magnet:?a&tr=x', name: null, source: 'dom' }], 2);
  assert.equal(s.links[0].uri, 'magnet:?a&tr=x');
});
test('link revisto na rede conta como recente', () => {
  let s = addLinks(empty('https://a/1'), [{ hash: 'h', uri: 'u', name: null, source: 'dom' }], 1000);
  s = addLinks(s, [{ hash: 'h', uri: 'u', name: null, source: 'network' }], 9000);
  assert.deepEqual(sameDocumentChange(s, 'https://a/2', 10000).links.map((l) => l.hash), ['h']);
});
