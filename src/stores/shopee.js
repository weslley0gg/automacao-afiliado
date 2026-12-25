import crypto from 'node:crypto';

const SHOPEE_API_URL = 'https://open-api.affiliate.shopee.com.br/graphql';

function safeUrl(raw) {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export function extractShopeeIds(url) {
  if (!url) return null;
  // Formato 1: ...-i.<shopId>.<itemId>
  const m1 = String(url).match(/-i\.(\d+)\.(\d+)/);
  if (m1) {
    return { shopId: m1[1], itemId: m1[2] };
  }
  // Formato 2: /product/<shopId>/<itemId>
  const m2 = String(url).match(/\/product\/(\d+)\/(\d+)/);
  if (m2) {
    return { shopId: m2[1], itemId: m2[2] };
  }
  return null;
}

export function buildShopeeSignature(appId, secret, payloadString, timestamp) {
  const base = `${appId}${timestamp}${payloadString}${secret}`;
  return crypto.createHash('sha256').update(base).digest('hex');
}

export function buildShopeeAuthHeader(appId, secret, payloadString, timestamp = Math.floor(Date.now() / 1000)) {
  const signature = buildShopeeSignature(appId, secret, payloadString, timestamp);
  return `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`;
}

export async function shopeeGraphQL(query, settings = {}) {
  const appId = (settings.shopee_app_id || '').trim();
  const secret = (settings.shopee_secret || '').trim();
  if (!appId || !secret) {
    throw new Error('Credenciais da Shopee Affiliate API não configuradas (SHOPEE_APP_ID e SHOPEE_SECRET).');
  }

  const payloadString = JSON.stringify({ query });
  const authHeader = buildShopeeAuthHeader(appId, secret, payloadString);

  const res = await fetch(SHOPEE_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: payloadString,
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`Shopee API retornou HTTP ${res.status}`);
  }

  const json = await res.json();
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    const msg = json.errors.map((e) => e.message || JSON.stringify(e)).join('; ');
    throw new Error(`Erro na API Shopee: ${msg}`);
  }
  return json.data;
}

export const shopeeStore = {
  id: 'shopee',
  name: 'Shopee',

  match(url) {
    const u = safeUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'shopee.com.br' ||
      host.endsWith('.shopee.com.br') ||
      host === 'shp.ee' ||
      host.endsWith('.shp.ee') ||
      host === 'shope.ee' ||
      host.endsWith('.shope.ee')
    );
  },

  isAffiliate(url) {
    const u = safeUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 's.shopee.com.br' ||
      host === 'shp.ee' ||
      host.endsWith('.shp.ee') ||
      host === 'shope.ee' ||
      host.endsWith('.shope.ee')
    ) {
      return true;
    }
    return (
      u.searchParams.has('af_siteid') ||
      u.searchParams.has('uls_trackid') ||
      u.searchParams.has('mmp_pid')
    );
  },

  async toAffiliate(url, settings = {}) {
    if (this.isAffiliate(url)) return url;
    const appId = (settings.shopee_app_id || '').trim();
    const secret = (settings.shopee_secret || '').trim();
    if (!appId || !secret) return url;

    try {
      const escapedUrl = JSON.stringify(url);
      const query = `mutation{generateShortLink(input:{originUrl:${escapedUrl},subIds:["whats"]}){shortLink}}`;
      const data = await shopeeGraphQL(query, settings);
      return data?.generateShortLink?.shortLink || url;
    } catch {
      return url;
    }
  },

  async scrape(url, settings = {}) {
    const ids = extractShopeeIds(url);
    const appId = (settings.shopee_app_id || '').trim();
    const secret = (settings.shopee_secret || '').trim();

    if (!appId || !secret) {
      return {
        title: null,
        price: null,
        old_price: null,
        image_url: null,
        resolved_url: url,
        error: 'Shopee exige credenciais da Affiliate API para busca automática. Preencha os dados manualmente.',
      };
    }

    if (!ids) {
      return {
        title: null,
        price: null,
        old_price: null,
        image_url: null,
        resolved_url: url,
        error: 'Não foi possível identificar shopId/itemId neste link da Shopee.',
      };
    }

    try {
      const query = `{productOfferV2(shopId:${ids.shopId},itemId:${ids.itemId},page:1,limit:1){nodes{itemId shopId productName price priceMin priceMax priceDiscountRate imageUrl offerLink productLink shopName sales commissionRate}}}`;
      const data = await shopeeGraphQL(query, settings);
      const node = data?.productOfferV2?.nodes?.[0];
      if (!node) {
        return {
          title: null,
          price: null,
          old_price: null,
          image_url: null,
          resolved_url: url,
          error: 'Produto não encontrado na API de afiliados da Shopee.',
        };
      }

      const price = node.price !== undefined && node.price !== null ? Number(node.price) : Number(node.priceMin);
      const validPrice = Number.isFinite(price) ? price : null;
      const discountRate = Number(node.priceDiscountRate);
      let oldPrice = null;
      if (validPrice !== null && Number.isFinite(discountRate) && discountRate > 0 && discountRate < 100) {
        oldPrice = Math.round((validPrice / (1 - discountRate / 100)) * 100) / 100;
      }

      return {
        title: node.productName || null,
        price: validPrice,
        old_price: oldPrice,
        image_url: node.imageUrl || null,
        affiliate_url_hint: node.offerLink || null,
        resolved_url: node.productLink || url,
        error: null,
      };
    } catch (err) {
      return {
        title: null,
        price: null,
        old_price: null,
        image_url: null,
        resolved_url: url,
        error: err.message,
      };
    }
  },
};

export default shopeeStore;
