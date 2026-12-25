import amazonStore from './amazon.js';
import mercadolivreStore from './mercadolivre.js';
import magaluStore from './magalu.js';
import shopeeStore from './shopee.js';
import { scrapeGeneric } from '../scraper/generic.js';

export const stores = [amazonStore, mercadolivreStore, magaluStore, shopeeStore];

export const fallbackStore = {
  id: 'outro',
  name: 'Outra loja',
  match: () => true,
  isAffiliate: () => false,
  toAffiliate: (url) => url,
  scrape: (url) => scrapeGeneric(url),
};

export function detectStore(url) {
  for (const store of stores) {
    if (store.match(url)) {
      return store;
    }
  }
  return fallbackStore;
}

export function getStoreById(id) {
  return stores.find((s) => s.id === id) || fallbackStore;
}
