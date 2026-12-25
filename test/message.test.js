import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMessage, calcDiscount } from '../src/message.js';

test('calcDiscount calcula percentual corretamente', () => {
  assert.equal(calcDiscount(1299.9, 1499.9), 13);
  assert.equal(calcDiscount(100, 100), null);
  assert.equal(calcDiscount(150, 100), null);
  assert.equal(calcDiscount(100, null), null);
});

test('renderMessage com preço antigo e cupom', () => {
  const msg = renderMessage({
    store: 'amazon',
    title: 'Echo Dot 5ª Geração',
    price: 299.9,
    old_price: 429.0,
    coupon: 'ECHO10',
    affiliate_url: 'https://www.amazon.com.br/dp/B09G9FPHY6?tag=teste-20',
  });

  assert.match(msg, /🔥 \*Echo Dot 5ª Geração\*/);
  assert.match(msg, /~De R\$\s*429,00~/);
  assert.match(msg, /💰 \*Por R\$\s*299,90\* \(-30%\)/);
  assert.match(msg, /🎟️ Cupom: \*ECHO10\*/);
  assert.match(msg, /🛒 Amazon/);
  assert.match(msg, /👉 https:\/\/www\.amazon\.com\.br\/dp\/B09G9FPHY6\?tag=teste-20/);
  assert.equal(msg.includes('\n\n\n'), false);
});

test('renderMessage sem preço antigo e sem cupom não deixa linhas vazias extras', () => {
  const msg = renderMessage({
    store: 'mercadolivre',
    title: 'Fone Bluetooth',
    price: 89.9,
    old_price: null,
    coupon: null,
    affiliate_url: 'https://mercadolivre.com/sec/abc',
  });

  assert.equal(msg.includes('~De'), false);
  assert.equal(msg.includes('Cupom'), false);
  assert.equal(msg.includes('(-'), false);
  assert.match(msg, /💰 \*Por R\$\s*89,90\*/);
  assert.match(msg, /🛒 Mercado Livre/);
  assert.equal(msg.includes('\n\n\n'), false);
});

test('renderMessage formata corretamente preços digitados como string no padrão BR', () => {
  const msg = renderMessage({
    store: 'mercadolivre',
    title: 'Smartphone Moto G17',
    price: '1.093,88',
    old_price: '1.332',
    affiliate_url: 'https://meli.la/teste',
  });

  assert.match(msg, /~De R\$\s*1\.332,00~/);
  assert.match(msg, /💰 \*Por R\$\s*1\.093,88\* \(-18%\)/);
});
