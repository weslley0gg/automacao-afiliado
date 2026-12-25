import { scrapeGeneric, splitTitlePrice } from '../scraper/generic.js';

function safeUrl(raw) {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export const mercadolivreStore = {
  id: 'mercadolivre',
  name: 'Mercado Livre',

  match(url) {
    const u = safeUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'mercadolivre.com.br' ||
      host.endsWith('.mercadolivre.com.br') ||
      host === 'mercadolivre.com' ||
      host.endsWith('.mercadolivre.com') ||
      host === 'mercadolibre.com' ||
      host.endsWith('.mercadolibre.com') ||
      host === 'meli.la' ||
      host.endsWith('.meli.la')
    );
  },

  isAffiliate(url) {
    const u = safeUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    if (host === 'meli.la' || host.endsWith('.meli.la')) return true;
    return u.pathname.includes('/sec/') || u.searchParams.has('matt_tool');
  },

  toAffiliate(url, settings = {}) {
    if (this.isAffiliate(url)) return url;
    const mattTool = (settings.ml_matt_tool || '').trim();
    const mattWord = (settings.ml_matt_word || '').trim();
    if (!mattTool && !mattWord) return url;

    const u = safeUrl(url);
    if (!u) return url;
    if (mattTool) u.searchParams.set('matt_tool', mattTool);
    if (mattWord) u.searchParams.set('matt_word', mattWord);
    return u.toString();
  },

  async scrape(url) {
    const result = await scrapeGeneric(url);
    const split = splitTitlePrice(result.title);
    return {
      ...result,
      title: split.title,
      price: result.price !== null ? result.price : split.price,
    };
  },
};

export default mercadolivreStore;
