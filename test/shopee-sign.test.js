import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { buildShopeeSignature, buildShopeeAuthHeader } from '../src/stores/shopee.js';

test('buildShopeeSignature e buildShopeeAuthHeader seguem SHA256(AppId + ts + payload + secret)', () => {
  const appId = '123456';
  const secret = 'segredo-teste';
  const timestamp = 1700000000;
  const payload = JSON.stringify({ query: '{productOfferV2{nodes{itemId}}}' });

  const expected = crypto
    .createHash('sha256')
    .update(`${appId}${timestamp}${payload}${secret}`)
    .digest('hex');

  assert.equal(buildShopeeSignature(appId, secret, payload, timestamp), expected);
  assert.equal(
    buildShopeeAuthHeader(appId, secret, payload, timestamp),
    `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${expected}`
  );
});
