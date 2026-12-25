import { getDb } from '../db.js';
import { getSettings } from '../config.js';
import { createFromUrl, recentlyPosted } from '../product-service.js';
import { enqueue, isWithinActiveWindow } from '../scheduler.js';
import shopeeDealsProvider from './shopee.js';

export const dealProviders = [shopeeDealsProvider];

export function listDealProviders(settings = getSettings()) {
  return dealProviders.map((p) => ({
    id: p.id,
    name: p.name,
    available: p.available(settings),
  }));
}

export async function searchDeals({ keyword = '', limit = 20, providerId = null } = {}) {
  const settings = getSettings();
  const providers = providerId
    ? dealProviders.filter((p) => p.id === providerId)
    : dealProviders.filter((p) => p.available(settings));

  if (providers.length === 0) {
    throw new Error(
      'Nenhum provedor de busca de ofertas disponível. Configure SHOPEE_APP_ID e SHOPEE_SECRET nas configurações.'
    );
  }

  const results = [];
  for (const provider of providers) {
    const items = await provider.search({ keyword, limit }, settings);
    results.push(...items);
  }
  return results;
}

function countAutoDealsToday() {
  const db = getDb();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM posts
       WHERE source = 'deals_auto' AND created_at >= ? AND status != 'canceled'`
    )
    .get(start.toISOString());
  return Number(row?.cnt || 0);
}

export async function runAutoDealsOnce() {
  const settings = getSettings();
  if (!settings.deals_auto_enabled) return { queued: 0, reason: 'disabled' };
  if (!isWithinActiveWindow(new Date(), settings)) return { queued: 0, reason: 'outside_window' };

  const perDay = Number(settings.deals_per_day ?? 5);
  if (countAutoDealsToday() >= perDay) return { queued: 0, reason: 'daily_limit' };

  const keywords = Array.isArray(settings.deals_keywords) ? settings.deals_keywords : [];
  if (keywords.length === 0) return { queued: 0, reason: 'no_keywords' };

  const minDiscount = Number(settings.deals_min_discount ?? 20);
  const availableProviders = dealProviders.filter((p) => p.available(settings));
  if (availableProviders.length === 0) return { queued: 0, reason: 'no_providers' };

  // Embaralha palavras-chave para variar as buscas
  const shuffled = [...keywords].sort(() => Math.random() - 0.5);

  for (const keyword of shuffled) {
    for (const provider of availableProviders) {
      try {
        const items = await provider.search({ keyword, limit: 20 }, settings);
        const candidates = items.filter((item) => {
          const disc = Number(item.discount || 0);
          if (disc < minDiscount) return false;
          if (!item.affiliate_url) return false;
          if (
            recentlyPosted({
              affiliate_url: item.affiliate_url,
              resolved_url: item.url,
              original_url: item.url,
            })
          ) {
            return false;
          }
          return true;
        });

        if (candidates.length > 0) {
          const chosen = candidates[0];
          const { product } = await createFromUrl(chosen.url || chosen.affiliate_url, {
            skipScrape: true,
            title: chosen.title,
            price: chosen.price,
            old_price: chosen.old_price,
            image_url: chosen.image_url,
            affiliate_url: chosen.affiliate_url,
          });
          enqueue(product.id, { when: 'next', source: 'deals_auto' });
          return { queued: 1, productId: product.id };
        }
      } catch (err) {
        console.error(`[deals] erro buscando "${keyword}" em ${provider.id}:`, err.message);
      }
    }
  }

  return { queued: 0, reason: 'no_match' };
}

export function createDealsAutoLoop() {
  let timer = null;
  let running = false;

  async function tick() {
    if (running) return;
    running = true;
    try {
      await runAutoDealsOnce();
    } catch (err) {
      console.error('[deals] erro no loop automático:', err);
    } finally {
      running = false;
    }
  }

  return {
    start() {
      if (timer) return;
      // Roda a cada 1 hora
      timer = setInterval(() => {
        tick().catch((err) => console.error('[deals] erro:', err));
      }, 60 * 60 * 1000);
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    tick,
  };
}
