import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePriceBR } from '../src/scraper/generic.js';

test('parsePriceBR converte formatos brasileiros e internacionais', () => {
  assert.equal(parsePriceBR('R$ 1.299,90'), 1299.9);
  assert.equal(parsePriceBR('1299.90'), 1299.9);
  assert.equal(parsePriceBR('1.299'), 1299);
  assert.equal(parsePriceBR('R$ 89,90'), 89.9);
  assert.equal(parsePriceBR('49'), 49);
  assert.equal(parsePriceBR(199.5), 199.5);
  assert.equal(parsePriceBR(''), null);
  assert.equal(parsePriceBR(null), null);
  assert.equal(parsePriceBR('sem preço'), null);
});
