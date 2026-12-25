import test from 'node:test';
import assert from 'node:assert/strict';
import { detectStore } from '../src/stores/index.js';
import amazonStore from '../src/stores/amazon.js';
import mercadolivreStore from '../src/stores/mercadolivre.js';
import magaluStore from '../src/stores/magalu.js';
import shopeeStore, { extractShopeeIds } from '../src/stores/shopee.js';

test('detectStore identifica as 4 lojas e fallback outro', () => {
  assert.equal(detectStore('https://www.amazon.com.br/dp/B09G9FPHY6').id, 'amazon');
  assert.equal(detectStore('https://amzn.to/3abcXYZ').id, 'amazon');
  assert.equal(detectStore('https://a.co/d/abc123').id, 'amazon');
  assert.equal(detectStore('https://www.mercadolivre.com.br/produto-p/MLB123').id, 'mercadolivre');
  assert.equal(detectStore('https://mercadolivre.com/sec/1AbCdEf').id, 'mercadolivre');
  assert.equal(detectStore('https://meli.la/1iZRCvT').id, 'mercadolivre');
  assert.equal(mercadolivreStore.isAffiliate('https://meli.la/1iZRCvT'), true);
  assert.equal(detectStore('https://www.magazineluiza.com.br/fone/p/123/ea/fone/').id, 'magalu');
  assert.equal(detectStore('https://www.magazinevoce.com.br/magazineteste/fone/p/123/').id, 'magalu');
  assert.equal(detectStore('https://shopee.com.br/Produto-i.12345.67890').id, 'shopee');
  assert.equal(detectStore('https://s.shopee.com.br/abc123').id, 'shopee');
  assert.equal(detectStore('https://shope.ee/abc123').id, 'shopee');
  assert.equal(shopeeStore.isAffiliate('https://shope.ee/abc123'), true);
  assert.equal(detectStore('https://www.exemplo.com.br/produto').id, 'outro');
});

test('Amazon adiciona e substitui tag removendo rastreamento', () => {
  const url = 'https://www.amazon.com.br/dp/B09G9FPHY6?tag=antiga-20&ref_=abc&utm_source=x&pd_rd_w=1';
  const out = amazonStore.toAffiliate(url, { amazon_tag: 'minhatag-20' });
  const parsed = new URL(out);
  assert.equal(parsed.searchParams.get('tag'), 'minhatag-20');
  assert.equal(parsed.searchParams.has('ref_'), false);
  assert.equal(parsed.searchParams.has('utm_source'), false);
  assert.equal(parsed.searchParams.has('pd_rd_w'), false);

  // Sem tag configurada, devolve como veio
  assert.equal(amazonStore.toAffiliate(url, {}), url);

  // Link curto amzn.to permanece intacto
  assert.equal(amazonStore.toAffiliate('https://amzn.to/3abcXYZ', { amazon_tag: 'minhatag-20' }), 'https://amzn.to/3abcXYZ');
});

test('Mercado Livre adiciona matt params e preserva link /sec/', () => {
  const normal = 'https://www.mercadolivre.com.br/fone-bluetooth/p/MLB12345';
  const withParams = mercadolivreStore.toAffiliate(normal, {
    ml_matt_tool: '123456',
    ml_matt_word: 'minhaloja',
  });
  const parsed = new URL(withParams);
  assert.equal(parsed.searchParams.get('matt_tool'), '123456');
  assert.equal(parsed.searchParams.get('matt_word'), 'minhaloja');

  // Sem config, mantém intacto
  assert.equal(mercadolivreStore.toAffiliate(normal, {}), normal);

  // Link /sec/ já é afiliado -> intacto
  const sec = 'https://mercadolivre.com/sec/2XyZ123';
  assert.equal(mercadolivreStore.isAffiliate(sec), true);
  assert.equal(
    mercadolivreStore.toAffiliate(sec, { ml_matt_tool: '999', ml_matt_word: 'abc' }),
    sec
  );
});

test('Magalu converte para magazinevoce e preserva link já afiliado', () => {
  const url = 'https://www.magazineluiza.com.br/smartphone-128gb/p/234567800/te/celu/';
  const out = magaluStore.toAffiliate(url, { magalu_store: 'minhaloja' });
  assert.equal(
    out,
    'https://www.magazinevoce.com.br/magazineminhaloja/smartphone-128gb/p/234567800/te/celu/'
  );

  // Se usuário já passou prefixo "magazine", não duplica
  const out2 = magaluStore.toAffiliate(url, { magalu_store: 'magazineminhaloja' });
  assert.equal(
    out2,
    'https://www.magazinevoce.com.br/magazineminhaloja/smartphone-128gb/p/234567800/te/celu/'
  );

  // Já é magazinevoce -> intacto
  assert.equal(magaluStore.toAffiliate(out, { magalu_store: 'outraloja' }), out);
});

test('Shopee extrai shopId e itemId nos dois formatos', () => {
  assert.deepEqual(
    extractShopeeIds('https://shopee.com.br/Fone-Bluetooth-i.112233.4455667788?sp_atk=1'),
    { shopId: '112233', itemId: '4455667788' }
  );
  assert.deepEqual(
    extractShopeeIds('https://shopee.com.br/product/998877/6655443322'),
    { shopId: '998877', itemId: '6655443322' }
  );
  assert.equal(extractShopeeIds('https://shopee.com.br/'), null);
  assert.equal(shopeeStore.isAffiliate('https://s.shopee.com.br/123abc'), true);
});
