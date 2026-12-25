import { getDb } from './db.js';
import { getSettings } from './config.js';
import { detectStore } from './stores/index.js';
import { parsePriceBR, resolveRedirect, scrapeGeneric } from './scraper/generic.js';

function cleanText(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s || null;
}

export function computeProductStatus(product) {
  if (product.title && product.affiliate_url) {
    return 'ready';
  }
  return 'draft';
}

export function recentlyPosted(product, dedupeDays = null) {
  const db = getDb();
  const days = dedupeDays ?? getSettings().dedupe_days ?? 3;
  if (!days || days <= 0) return false;

  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const urls = [product.affiliate_url, product.resolved_url, product.original_url].filter(Boolean);
  if (urls.length === 0) return false;

  const placeholders = urls.map(() => '?').join(', ');
  const row = db
    .prepare(
      `SELECT p.id, sl.sent_at
       FROM send_log sl
       JOIN posts po ON po.id = sl.post_id
       JOIN products p ON p.id = po.product_id
       WHERE sl.status = 'sent'
         AND sl.sent_at >= ?
         AND (p.affiliate_url IN (${placeholders}) OR p.resolved_url IN (${placeholders}))
       LIMIT 1`
    )
    .get(cutoff, ...urls, ...urls);

  return Boolean(row);
}

export function chooseAffiliateUrl({ originalUrl, resolvedUrl, store, originalIsAffiliate, hint }) {
  if (originalIsAffiliate) {
    return originalUrl;
  }
  if (resolvedUrl && resolvedUrl !== originalUrl && store?.isAffiliate?.(resolvedUrl)) {
    return originalUrl;
  }
  if (hint) {
    return hint;
  }
  return null;
}

export async function createFromUrl(rawUrl, overrides = {}) {
  const url = String(rawUrl || '').trim();
  if (!url) {
    throw new Error('URL do produto é obrigatória.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('URL inválida.');
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('A URL precisa começar com http:// ou https://.');
  }

  const settings = getSettings();
  let store = detectStore(url);
  let originalIsAffiliate = store.isAffiliate(url);

  // Resolver redirect se for link curto ou de afiliado para scraping (ou para detectar loja real)
  let resolvedUrl = url;
  if (
    originalIsAffiliate ||
    store.id === 'outro' ||
    /^(amzn\.to|a\.co|shp\.ee|shope\.ee|s\.shopee\.com\.br|meli\.la|mercadolivre\.com)$/i.test(
      parsedUrl.hostname
    )
  ) {
    resolvedUrl = await resolveRedirect(url);
    if (store.id === 'outro') {
      const detectedResolved = detectStore(resolvedUrl);
      if (detectedResolved.id !== 'outro') {
        store = detectedResolved;
      }
    }
    originalIsAffiliate = originalIsAffiliate || store.isAffiliate(url);
  }

  // Scraping (pular se todos os dados principais vieram por override com skipScrape)
  let scraped = { title: null, price: null, old_price: null, image_url: null, resolved_url: resolvedUrl, error: null };
  if (!overrides.skipScrape) {
    try {
      if (typeof store.scrape === 'function') {
        scraped = await store.scrape(resolvedUrl, settings);
      } else {
        scraped = await scrapeGeneric(resolvedUrl);
      }
      if (scraped.resolved_url) {
        resolvedUrl = scraped.resolved_url;
      }
    } catch (err) {
      scraped.error = err?.message || 'Falha ao buscar dados do produto';
    }
  }

  // Regra-chave: se o usuário já colou link de afiliado (ou link curto que aponta para afiliado), manter intacto
  let affiliateUrl = cleanText(overrides.affiliate_url);
  if (!affiliateUrl) {
    affiliateUrl =
      chooseAffiliateUrl({
        originalUrl: url,
        resolvedUrl,
        store,
        originalIsAffiliate,
        hint: scraped.affiliate_url_hint,
      }) ?? (await Promise.resolve(store.toAffiliate(resolvedUrl || url, settings)));
  }

  const title = cleanText(overrides.title) ?? cleanText(scraped.title);
  const price =
    overrides.price !== undefined && overrides.price !== null && overrides.price !== ''
      ? parsePriceBR(overrides.price)
      : scraped.price;
  const oldPrice =
    overrides.old_price !== undefined && overrides.old_price !== null && overrides.old_price !== ''
      ? parsePriceBR(overrides.old_price)
      : scraped.old_price;
  const imageUrl = cleanText(overrides.image_url) ?? cleanText(scraped.image_url);
  const coupon = cleanText(overrides.coupon);
  const note = cleanText(overrides.note);

  const productData = {
    store: store.id,
    original_url: url,
    affiliate_url: affiliateUrl,
    resolved_url: resolvedUrl,
    title,
    price,
    old_price: oldPrice !== null && price !== null && oldPrice > price ? oldPrice : null,
    image_url: imageUrl,
    coupon,
    note,
  };

  const status = computeProductStatus(productData);
  const createdAt = new Date().toISOString();

  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO products
       (store, original_url, affiliate_url, resolved_url, title, price, old_price, image_url, coupon, note, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      productData.store,
      productData.original_url,
      productData.affiliate_url,
      productData.resolved_url,
      productData.title,
      productData.price,
      productData.old_price,
      productData.image_url,
      productData.coupon,
      productData.note,
      status,
      createdAt
    );

  const product = getProductById(Number(info.lastInsertRowid));
  const warnings = [];
  if (scraped.error) warnings.push(scraped.error);
  if (product.price === null) warnings.push('Preço não detectado automaticamente.');
  if (recentlyPosted(product)) {
    warnings.push(`Este produto já foi divulgado nos últimos ${settings.dedupe_days} dia(s).`);
  }

  return { product, warnings };
}

export function getProductById(id) {
  const db = getDb();
  return db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id)) || null;
}

export function listProducts(limit = 100) {
  const db = getDb();
  return db.prepare('SELECT * FROM products ORDER BY id DESC LIMIT ?').all(Number(limit));
}

export function updateProduct(id, patch = {}) {
  const existing = getProductById(id);
  if (!existing) return null;

  const updated = {
    title: patch.title !== undefined ? cleanText(patch.title) : existing.title,
    price:
      patch.price !== undefined
        ? patch.price === '' || patch.price === null
          ? null
          : parsePriceBR(patch.price)
        : existing.price,
    old_price:
      patch.old_price !== undefined
        ? patch.old_price === '' || patch.old_price === null
          ? null
          : parsePriceBR(patch.old_price)
        : existing.old_price,
    image_url: patch.image_url !== undefined ? cleanText(patch.image_url) : existing.image_url,
    affiliate_url:
      patch.affiliate_url !== undefined
        ? cleanText(patch.affiliate_url) || existing.affiliate_url
        : existing.affiliate_url,
    coupon: patch.coupon !== undefined ? cleanText(patch.coupon) : existing.coupon,
    note: patch.note !== undefined ? cleanText(patch.note) : existing.note,
    store: patch.store !== undefined ? cleanText(patch.store) || existing.store : existing.store,
  };

  const status = computeProductStatus(updated);
  const db = getDb();
  db.prepare(
    `UPDATE products
     SET title = ?, price = ?, old_price = ?, image_url = ?, affiliate_url = ?, coupon = ?, note = ?, store = ?, status = ?
     WHERE id = ?`
  ).run(
    updated.title,
    updated.price,
    updated.old_price,
    updated.image_url,
    updated.affiliate_url,
    updated.coupon,
    updated.note,
    updated.store,
    status,
    Number(id)
  );

  return getProductById(id);
}

export function deleteProduct(id) {
  const db = getDb();
  const info = db.prepare('DELETE FROM products WHERE id = ?').run(Number(id));
  return info.changes > 0;
}
