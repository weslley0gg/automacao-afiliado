import * as cheerio from 'cheerio';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function parsePriceBR(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? input : null;
  }

  const raw = String(input).trim();
  if (!raw) return null;

  // Extrai o primeiro bloco numérico com pontos/vírgulas
  const match = raw.match(/\d[\d.,]*/);
  if (!match) return null;
  let numStr = match[0];

  const hasComma = numStr.includes(',');
  const hasDot = numStr.includes('.');

  if (hasComma && hasDot) {
    // Ex: "1.299,90" vs "1,299.90"
    if (numStr.lastIndexOf(',') > numStr.lastIndexOf('.')) {
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Ex: "1299,90" ou "1,299"
    const parts = numStr.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      numStr = `${parts[0]}.${parts[1]}`;
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  } else if (hasDot) {
    // Ex: "1299.90" (decimal) vs "1.299" (milhar brasileiro) vs "1.299.000"
    const parts = numStr.split('.');
    if (parts.length > 2) {
      numStr = parts.join('');
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1) {
      numStr = parts.join('');
    }
  }

  const val = Number(numStr);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

export async function resolveRedirect(url) {
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(15000),
    });
    // Cancelar corpo se não formos ler aqui
    try {
      await res.body?.cancel();
    } catch {
      // ignora
    }
    return res.url || url;
  } catch {
    return url;
  }
}

export async function fetchHtml(url) {
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(15000),
    });

    const resolvedUrl = res.url || url;
    if (!res.ok) {
      return {
        html: null,
        resolvedUrl,
        error: `HTTP ${res.status} ao acessar a página`,
      };
    }

    const html = await res.text();
    return { html, resolvedUrl, error: null };
  } catch (err) {
    return {
      html: null,
      resolvedUrl: url,
      error: err?.message || 'Erro ao acessar a URL',
    };
  }
}

function collectJsonLdNodes(data, out = []) {
  if (!data) return out;
  if (Array.isArray(data)) {
    for (const item of data) collectJsonLdNodes(item, out);
  } else if (typeof data === 'object') {
    out.push(data);
    if (Array.isArray(data['@graph'])) {
      collectJsonLdNodes(data['@graph'], out);
    }
  }
  return out;
}

function isProductType(typeVal) {
  if (!typeVal) return false;
  if (Array.isArray(typeVal)) {
    return typeVal.some((t) => String(t).toLowerCase() === 'product');
  }
  return String(typeVal).toLowerCase() === 'product';
}

function extractImageFromLd(img) {
  if (!img) return null;
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return extractImageFromLd(img[0]);
  if (typeof img === 'object') return img.url || img.contentUrl || null;
  return null;
}

function extractPricesFromOffers(offers) {
  if (!offers) return { price: null, oldPrice: null };
  const list = Array.isArray(offers) ? offers : [offers];
  for (const offer of list) {
    if (!offer || typeof offer !== 'object') continue;
    const price = parsePriceBR(offer.price ?? offer.lowPrice);
    const highPrice = parsePriceBR(offer.highPrice);
    if (price !== null) {
      return {
        price,
        oldPrice: highPrice !== null && highPrice > price ? highPrice : null,
      };
    }
  }
  return { price: null, oldPrice: null };
}

export function parseHtml(html) {
  if (!html || typeof html !== 'string') {
    return { title: null, price: null, old_price: null, image_url: null };
  }

  const $ = cheerio.load(html);
  let title = null;
  let price = null;
  let oldPrice = null;
  let imageUrl = null;

  // 1. JSON-LD (@type Product)
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const nodes = collectJsonLdNodes(parsed);
      for (const node of nodes) {
        if (!isProductType(node['@type'])) continue;
        if (!title && node.name) title = String(node.name).trim();
        if (!imageUrl) imageUrl = extractImageFromLd(node.image);
        if (price === null && node.offers) {
          const extracted = extractPricesFromOffers(node.offers);
          if (extracted.price !== null) price = extracted.price;
          if (oldPrice === null && extracted.oldPrice !== null) oldPrice = extracted.oldPrice;
        }
      }
    } catch {
      // ignora JSON-LD inválido
    }
  });

  // 2. Meta itemprop="price"
  if (price === null) {
    const itempropPrice =
      $('meta[itemprop="price"]').attr('content') ||
      $('[itemprop="price"]').first().attr('content') ||
      $('[itemprop="price"]').first().text();
    price = parsePriceBR(itempropPrice);
  }

  // 3. Open Graph / product:price:amount
  if (!title) {
    title =
      $('meta[property="og:title"]').attr('content')?.trim() ||
      $('title').first().text().trim() ||
      null;
  }

  if (!imageUrl) {
    imageUrl =
      $('meta[property="og:image"]').attr('content')?.trim() ||
      $('meta[name="twitter:image"]').attr('content')?.trim() ||
      null;
  }

  if (price === null) {
    const ogPrice =
      $('meta[property="product:price:amount"]').attr('content') ||
      $('meta[property="og:price:amount"]').attr('content');
    price = parsePriceBR(ogPrice);
  }

  return {
    title: title || null,
    price,
    old_price: oldPrice !== null && price !== null && oldPrice > price ? oldPrice : null,
    image_url: imageUrl || null,
  };
}

export function splitTitlePrice(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') {
    return { title: rawTitle ?? null, price: null };
  }
  const m = rawTitle.match(/\s*[-–|]\s*R\$\s*([\d.,]+)\s*$/);
  if (!m) {
    return { title: rawTitle.trim() || null, price: null };
  }
  const cleaned = rawTitle.slice(0, m.index).trim();
  const price = parsePriceBR(m[1]);
  return {
    title: cleaned || rawTitle.trim(),
    price,
  };
}

export async function scrapeGeneric(url) {
  const fetched = await fetchHtml(url);
  if (fetched.error || !fetched.html) {
    return {
      title: null,
      price: null,
      old_price: null,
      image_url: null,
      resolved_url: fetched.resolvedUrl || url,
      error: fetched.error || 'Não foi possível carregar a página',
    };
  }

  const parsed = parseHtml(fetched.html);
  const split = splitTitlePrice(parsed.title);
  const price = parsed.price !== null ? parsed.price : split.price;

  return {
    ...parsed,
    title: split.title,
    price,
    resolved_url: fetched.resolvedUrl || url,
    error: null,
  };
}
