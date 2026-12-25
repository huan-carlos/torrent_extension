const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseMagnet, extractMagnets } = require('../../extension/src/extractor.js');

const H = 'a'.repeat(40);
const M = `magnet:?xt=urn:btih:${H}&dn=Ubuntu+26.04%20ISO`;

test('parse: hash e nome', () => assert.deepEqual(parseMagnet(M), { hash: `btih:${H}`, uri: M, name: 'Ubuntu 26.04 ISO' }));
test('parse: rejeita sem xt válido', () => {
  for (const s of ['magnet:?dn=x', 'magnet:?xt=urn:sha1:abc', 'magnet:?xt=urn:btih:123', 'http://x', ''])
    assert.equal(parseMagnet(s), null);
});
test('base32 e hex do mesmo torrent unificam', () => {
  const r = extractMagnets(`magnet:?xt=urn:btih:${'A'.repeat(32)} magnet:?xt=urn:btih:${'0'.repeat(40)}`);
  assert.equal(r.length, 1);
});
test('btmh v2', () => assert.equal(extractMagnets(`magnet:?xt=urn:btmh:1220${'b'.repeat(64)}`)[0].hash, `btmh:1220${'b'.repeat(64)}`));
for (const [nome, texto] of [
  ['entidade', `magnet:?xt=urn:btih:${H}&amp;dn=x`],
  ['percent', encodeURIComponent(`magnet:?xt=urn:btih:${H}&dn=x`)],
  ['json', `{"u":"magnet:?xt=urn:btih:${H}\\u0026dn=x"}`],
  ['js', `var a='magnet:?xt\\x3Durn:btih:${H}&dn=x';`],
]) test(`codificado: ${nome}`, () => assert.equal(extractMagnets(texto)[0].uri, `magnet:?xt=urn:btih:${H}&dn=x`));
test('pontuação final fora', () => assert.equal(extractMagnets(`(veja magnet:?xt=urn:btih:${H}).`)[0].uri, `magnet:?xt=urn:btih:${H}`));
test('parêntese que faz parte do nome fica', () => assert.equal(extractMagnets(`magnet:?xt=urn:btih:${H}&dn=Filme(2026)`)[0].name, 'Filme(2026)'));
test('dn malformado não lança', () => assert.doesNotThrow(() => parseMagnet(`magnet:?xt=urn:btih:${H}&dn=%E0%A4`)));
test('uri acima de 32768 caracteres é ignorada', () => assert.equal(parseMagnet(M + '&tr=' + 'a'.repeat(33000)), null));
