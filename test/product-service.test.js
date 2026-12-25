import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseAffiliateUrl } from '../src/product-service.js';
import mercadolivreStore from '../src/stores/mercadolivre.js';

test('chooseAffiliateUrl mantém link curto quando redirect cai em URL de afiliado', () => {
  const originalUrl = 'https://meli.la/1iZRCvT';
  const resolvedUrl =
    'https://www.mercadolivre.com.br/social/wesleisantana22?matt_word=wesleisantana22&matt_tool=38069312&ref=abc';

  const chosen = chooseAffiliateUrl({
    originalUrl,
    resolvedUrl,
    store: mercadolivreStore,
    originalIsAffiliate: false,
    hint: null,
  });

  assert.equal(chosen, originalUrl);
});

test('chooseAffiliateUrl retorna null quando não há redirect e não é afiliado', () => {
  const url = 'https://www.mercadolivre.com.br/fone-bluetooth/p/MLB12345';
  const chosen = chooseAffiliateUrl({
    originalUrl: url,
    resolvedUrl: url,
    store: mercadolivreStore,
    originalIsAffiliate: false,
    hint: null,
  });

  assert.equal(chosen, null);
});
