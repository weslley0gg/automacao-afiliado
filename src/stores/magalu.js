import * as cheerio from 'cheerio';
import { fetchHtml, parseHtml, parsePriceBR } from '../scraper/generic.js';

function safeUrl(raw) {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export const magaluStore = {
  id: 'magalu',
  name: 'Magazine Luiza',

  match(url) {
    const u = safeUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'magazineluiza.com.br' ||
      host.endsWith('.magazineluiza.com.br') ||
      host === 'magazinevoce.com.br' ||
      host.endsWith('.magazinevoce.com.br')
    );
  },

  isAffiliate(url) {
    const u = safeUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    return host === 'magazinevoce.com.br' || host.endsWith('.magazinevoce.com.br');
  },

  toAffiliate(url, settings = {}) {
    if (this.isAffiliate(url)) return url;
    const rawStore = (settings.magalu_store || '').trim().replace(/^\/+|\/+$/g, '');
    if (!rawStore) return url;

    const u = safeUrl(url);
    if (!u) return url;

    const storeSlug = rawStore.toLowerCase().startsWith('magazine')
      ? rawStore
      : `magazine${rawStore}`;

    const pathname = u.pathname.startsWith('/') ? u.pathname : `/${u.pathname}`;
    return `https://www.magazinevoce.com.br/${storeSlug}${pathname}`;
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
        error: fetched.error || 'Não foi possível acessar a página do Magazine Luiza',
      };
    }

    const parsed = parseHtml(fetched.html);
    if (parsed.title && parsed.price !== null) {
      return {
        ...parsed,
        resolved_url: fetched.resolvedUrl || url,
        error: null,
      };
    }

    // Fallback: __NEXT_DATA__ do Magazine Luiza
    try {
      const $ = cheerio.load(fetched.html);
      const nextRaw = $('script#__NEXT_DATA__').html();
      if (nextRaw) {
        const nextData = JSON.parse(nextRaw);
        const product =
          nextData?.props?.pageProps?.data?.product ||
          nextData?.props?.pageProps?.product ||
          null;
        if (product) {
          const title = parsed.title || product.title || product.name || null;
          const bestPrice =
            product?.price?.bestPrice ??
            product?.price?.price ??
            product?.bestPrice ??
            null;
          const listPrice =
            product?.price?.listPrice ??
            product?.price?.originalPrice ??
            null;
          const price = parsed.price ?? parsePriceBR(bestPrice);
          const oldPrice = parsed.old_price ?? parsePriceBR(listPrice);
          const imageUrl =
            parsed.image_url ||
            (Array.isArray(product.media?.images) ? product.media.images[0] : null) ||
            product.image ||
            null;

          return {
            title,
            price,
            old_price: oldPrice && price && oldPrice > price ? oldPrice : null,
            image_url: imageUrl,
            resolved_url: fetched.resolvedUrl || url,
            error: null,
          };
        }
      }
    } catch {
      // ignora erro de parse do __NEXT_DATA__
    }

    return {
      ...parsed,
      resolved_url: fetched.resolvedUrl || url,
      error: parsed.title ? null : 'Não foi possível extrair os dados do Magazine Luiza',
    };
  },
};

export default magaluStore;
