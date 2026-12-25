import * as cheerio from 'cheerio';
import { fetchHtml, parseHtml, parsePriceBR } from '../scraper/generic.js';

const TRACKING_PARAMS = new Set([
  'ref',
  'ref_',
  'qid',
  'sr',
  'sprefix',
  'crid',
  'dib',
  'dib_tag',
  'keywords',
  'fbclid',
  'gclid',
  'linkCode',
  'camp',
  'creative',
  'creativeASIN',
  'linkId',
  'ascsubtag',
  'psc',
  'smid',
]);

function safeUrl(raw) {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export const amazonStore = {
  id: 'amazon',
  name: 'Amazon',

  match(url) {
    const u = safeUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'amazon.com.br' ||
      host.endsWith('.amazon.com.br') ||
      host === 'amzn.to' ||
      host === 'amzn.com' ||
      host.endsWith('.amzn.com') ||
      host === 'a.co' ||
      host.endsWith('.a.co')
    );
  },

  isAffiliate(url) {
    const u = safeUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'amzn.to' ||
      host === 'amzn.com' ||
      host.endsWith('.amzn.com') ||
      host === 'a.co' ||
      host.endsWith('.a.co')
    ) {
      return true;
    }
    return u.searchParams.has('tag');
  },

  toAffiliate(url, settings = {}) {
    const tag = (settings.amazon_tag || '').trim();
    if (!tag) return url;

    const u = safeUrl(url);
    if (!u) return url;
    const host = u.hostname.toLowerCase();

    // Links curtos já são de afiliado/redirecionamento: manter intactos
    if (
      host === 'amzn.to' ||
      host === 'amzn.com' ||
      host.endsWith('.amzn.com') ||
      host === 'a.co' ||
      host.endsWith('.a.co')
    ) {
      return url;
    }

    for (const key of [...u.searchParams.keys()]) {
      const lower = key.toLowerCase();
      if (
        TRACKING_PARAMS.has(key) ||
        lower.startsWith('utm_') ||
        lower.startsWith('pf_rd_') ||
        lower.startsWith('pd_rd_')
      ) {
        u.searchParams.delete(key);
      }
    }
    u.searchParams.set('tag', tag);
    return u.toString();
  },

  async scrape(url) {
    const fetched = await fetchHtml(url);
    if (fetched.error || !fetched.html) {
      return {
        title: null,
        price: null,
        old_price: null,
        image_url: null,
        resolved_url: fetched.resolvedUrl || url,
        error: fetched.error || 'Não foi possível acessar a página da Amazon',
      };
    }

    const $ = cheerio.load(fetched.html);
    const title = $('#productTitle').text().trim() || null;

    const priceText = $('.a-price .a-offscreen').first().text().trim();
    const price = parsePriceBR(priceText);

    const oldPriceText = $('.a-text-price .a-offscreen').first().text().trim();
    let oldPrice = parsePriceBR(oldPriceText);
    if (oldPrice !== null && price !== null && oldPrice <= price) {
      oldPrice = null;
    }

    const imageUrl =
      $('#landingImage').attr('data-old-hires') ||
      $('#landingImage').attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      null;

    if (!title && price === null) {
      const fallback = parseHtml(fetched.html);
      return {
        ...fallback,
        resolved_url: fetched.resolvedUrl || url,
        error:
          fallback.title || fallback.price !== null
            ? null
            : 'Amazon bloqueou a leitura automática (captcha). Preencha manualmente.',
      };
    }

    return {
      title,
      price,
      old_price: oldPrice,
      image_url: imageUrl,
      resolved_url: fetched.resolvedUrl || url,
      error: null,
    };
  },
};

export default amazonStore;
