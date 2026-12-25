import { parse } from 'csv-parse/sync';
import { createFromUrl } from './product-service.js';
import { enqueue } from './scheduler.js';

function detectDelimiter(csvText) {
  const firstLine = String(csvText || '').split(/\r?\n/)[0] || '';
  const commas = (firstLine.match(/,/g) || []).length;
  const semicolons = (firstLine.match(/;/g) || []).length;
  return semicolons > commas ? ';' : ',';
}

export function parseWhenBR(str) {
  const raw = String(str || '').trim();
  if (!raw) return 'next';
  if (raw.toLowerCase() === 'agora' || raw.toLowerCase() === 'now') return 'now';
  if (raw.toLowerCase() === 'fila' || raw.toLowerCase() === 'next') return 'next';

  // Formato dd/mm/aaaa HH:MM
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/);
  if (m) {
    const [, dd, mm, yyyy, hh, min] = m;
    const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(min), 0, 0);
    if (!Number.isNaN(d.getTime())) return d;
  }

  // Fallback ISO
  const iso = new Date(raw);
  if (!Number.isNaN(iso.getTime())) return iso;

  throw new Error(`Formato de data/hora inválido em "quando": "${raw}". Use "agora", vazio ou "dd/mm/aaaa HH:MM".`);
}

export async function importCsv(csvText, options = {}) {
  const text = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!text) {
    throw new Error('O conteúdo CSV está vazio.');
  }

  const delimiter = detectDelimiter(text);
  let records;
  try {
    records = parse(text, {
      columns: (header) => header.map((h) => String(h || '').trim().toLowerCase()),
      delimiter,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    });
  } catch (err) {
    throw new Error(`Erro ao ler o CSV: ${err.message}`);
  }

  const report = {
    ok: 0,
    drafts: 0,
    errors: [],
  };

  for (let i = 0; i < records.length; i++) {
    const lineNum = i + 2; // linha 1 = cabeçalho
    const row = records[i];
    const link = (row.link || row.url || '').trim();

    if (!link) {
      report.errors.push({ linha: lineNum, erro: 'Coluna "link" obrigatória está vazia.' });
      continue;
    }

    try {
      const overrides = {
        title: row.titulo || undefined,
        price: row.preco || undefined,
        old_price: row.preco_antigo || undefined,
        image_url: row.imagem || undefined,
        coupon: row.cupom || undefined,
        note: row.obs || undefined,
      };

      const { product } = await createFromUrl(link, overrides);

      if (product.status === 'ready') {
        const when = parseWhenBR(row.quando);
        try {
          enqueue(product.id, {
            when,
            groupJids: options.groupJids,
            source: 'csv',
          });
          report.ok++;
        } catch (enqueueErr) {
          // Produto criado, mas não foi possível enfileirar (ex: nenhum grupo habilitado)
          report.errors.push({
            linha: lineNum,
            erro: `Produto #${product.id} criado, mas não enfileirado: ${enqueueErr.message}`,
          });
        }
      } else {
        report.drafts++;
      }
    } catch (err) {
      report.errors.push({
        linha: lineNum,
        erro: err?.message || 'Erro desconhecido ao importar linha.',
      });
    }
  }

  return report;
}
