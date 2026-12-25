import { getDb } from './db.js';

export const DEFAULT_TEMPLATE = [
  '🔥 *{titulo}*',
  '',
  '{preco_antigo_linha}💰 *Por {preco}*{desconto_linha}',
  '{cupom_linha}🛒 {loja}',
  '👉 {link}',
].join('\n');

export function getDefaultSettings() {
  return {
    template: DEFAULT_TEMPLATE,
    interval_min: 30,
    active_start: '08:00',
    active_end: '22:00',
    group_delay_min_sec: 15,
    group_delay_max_sec: 45,
    daily_limit_per_group: 20,
    dedupe_days: 3,
    amazon_tag: process.env.AMAZON_TAG || '',
    ml_matt_tool: process.env.ML_MATT_TOOL || '',
    ml_matt_word: process.env.ML_MATT_WORD || '',
    magalu_store: process.env.MAGALU_STORE || '',
    shopee_app_id: process.env.SHOPEE_APP_ID || '',
    shopee_secret: process.env.SHOPEE_SECRET || '',
    deals_auto_enabled: false,
    deals_keywords: [],
    deals_per_day: 5,
    deals_min_discount: 20,
  };
}

export function getSettings() {
  const db = getDb();
  const defaults = getDefaultSettings();
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const result = { ...defaults };

  for (const row of rows) {
    try {
      result[row.key] = JSON.parse(row.value);
    } catch {
      result[row.key] = row.value;
    }
  }
  return result;
}

export function getSetting(key) {
  const all = getSettings();
  return all[key];
}

const ALLOWED_KEYS = new Set(Object.keys(getDefaultSettings()));

export function updateSettings(partial) {
  const db = getDb();
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );

  for (const [key, rawValue] of Object.entries(partial || {})) {
    if (!ALLOWED_KEYS.has(key)) continue;
    let value = rawValue;

    if (
      [
        'interval_min',
        'group_delay_min_sec',
        'group_delay_max_sec',
        'daily_limit_per_group',
        'dedupe_days',
        'deals_per_day',
        'deals_min_discount',
      ].includes(key)
    ) {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0) continue;
      value = n;
    } else if (key === 'deals_auto_enabled') {
      value = Boolean(value);
    } else if (key === 'deals_keywords') {
      if (typeof value === 'string') {
        value = value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (Array.isArray(value)) {
        value = value.map((s) => String(s).trim()).filter(Boolean);
      } else {
        value = [];
      }
    } else if (typeof value === 'string') {
      value = key === 'template' ? value : value.trim();
    }

    upsert.run(key, JSON.stringify(value));
  }

  return getSettings();
}
