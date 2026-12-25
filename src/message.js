import { DEFAULT_TEMPLATE } from './config.js';
import { getStoreById } from './stores/index.js';
import { parsePriceBR } from './scraper/generic.js';

const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export function formatBRL(value) {
  const n = parsePriceBR(value);
  if (n === null) return '';
  return brlFormatter.format(n);
}

export function calcDiscount(price, oldPrice) {
  const p = parsePriceBR(price);
  const o = parsePriceBR(oldPrice);
  if (p === null || o === null || o <= p || o <= 0) {
    return null;
  }
  const pct = Math.round(((o - p) / o) * 100);
  return pct > 0 ? pct : null;
}

export function renderMessage(product, template = DEFAULT_TEMPLATE) {
  const tpl = template || DEFAULT_TEMPLATE;
  const storeObj = getStoreById(product.store);
  const loja = product.store_name || storeObj.name || 'Loja';

  const titulo = (product.title || '').trim();
  const preco = formatBRL(product.price);
  const precoAntigo = formatBRL(product.old_price);
  const discountPct = calcDiscount(product.price, product.old_price);
  const desconto = discountPct !== null ? `${discountPct}%` : '';
  const link = (product.affiliate_url || product.original_url || '').trim();
  const cupom = (product.coupon || '').trim();
  const obs = (product.note || '').trim();

  const precoAntigoLinha = precoAntigo && discountPct !== null ? `~De ${precoAntigo}~\n` : precoAntigo && !preco ? `~De ${precoAntigo}~\n` : '';
  const descontoLinha = discountPct !== null ? ` (-${discountPct}%)` : '';
  const cupomLinha = cupom ? `🎟️ Cupom: *${cupom}*\n` : '';
  const obsLinha = obs ? `📝 ${obs}\n` : '';

  const replacements = {
    '{titulo}': titulo,
    '{preco}': preco || 'Consulte no link',
    '{preco_antigo}': precoAntigo,
    '{preco_antigo_linha}': precoAntigoLinha,
    '{desconto}': desconto,
    '{desconto_linha}': descontoLinha,
    '{link}': link,
    '{loja}': loja,
    '{cupom}': cupom,
    '{cupom_linha}': cupomLinha,
    '{obs}': obs,
    '{obs_linha}': obsLinha,
  };

  let output = tpl;
  for (const [token, val] of Object.entries(replacements)) {
    output = output.split(token).join(val);
  }

  // Normaliza quebras de linha e remove linhas vazias duplicadas
  output = output
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return output;
}
