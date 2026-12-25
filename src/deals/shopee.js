import { shopeeGraphQL } from '../stores/shopee.js';

export const shopeeDealsProvider = {
  id: 'shopee',
  name: 'Shopee',

  available(settings = {}) {
    return Boolean((settings.shopee_app_id || '').trim() && (settings.shopee_secret || '').trim());
  },

  async search({ keyword = '', limit = 20 } = {}, settings = {}) {
    if (!this.available(settings)) {
      throw new Error(
        'Configure SHOPEE_APP_ID e SHOPEE_SECRET nas configurações para buscar ofertas da Shopee.'
      );
    }

    const cleanKeyword = String(keyword || '').trim();
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const kwArg = cleanKeyword ? `keyword:${JSON.stringify(cleanKeyword)},` : '';
    // sortType: 2 = maior comissão/vendas/desconto conforme API Shopee Affiliate
    const query = `{productOfferV2(${kwArg}sortType:2,page:1,limit:${safeLimit}){nodes{itemId shopId productName price priceMin priceMax priceDiscountRate imageUrl offerLink productLink shopName sales commissionRate}}}`;

    const data = await shopeeGraphQL(query, settings);
    const nodes = data?.productOfferV2?.nodes || [];

    return nodes.map((node) => {
      const price =
        node.price !== undefined && node.price !== null
          ? Number(node.price)
          : Number(node.priceMin);
      const validPrice = Number.isFinite(price) ? price : null;
      const discount = Number.isFinite(Number(node.priceDiscountRate))
        ? Math.round(Number(node.priceDiscountRate))
        : null;

      let oldPrice = null;
      if (validPrice !== null && discount !== null && discount > 0 && discount < 100) {
        oldPrice = Math.round((validPrice / (1 - discount / 100)) * 100) / 100;
      }

      return {
        title: node.productName || 'Produto Shopee',
        price: validPrice,
        old_price: oldPrice,
        image_url: node.imageUrl || null,
        affiliate_url: node.offerLink || node.productLink || '',
        url: node.productLink || node.offerLink || '',
        discount,
        store: 'shopee',
        shop_name: node.shopName || null,
        sales: node.sales ?? null,
      };
    });
  },
};

export default shopeeDealsProvider;
