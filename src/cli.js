import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { parseWhenBR } from './csv-import.js';

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function api(endpoint, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } catch {
    console.error('Não foi possível conectar ao servidor local. Inicie com: npm start');
    process.exit(1);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Erro (${res.status}): ${data.error || res.statusText}`);
    process.exit(1);
  }
  return data;
}

function showHelp() {
  console.log(`
Uso: npm run cli -- <comando> [opções]

Comandos:
  add <url> [--agora | --fila | --agendar "dd/mm/aaaa HH:MM"]
      Cadastra um produto pela URL e opcionalmente envia/enfileira.
  import <arquivo.csv>
      Importa produtos a partir de um arquivo CSV.
  fila
      Lista os posts pendentes na fila.
  grupos
      Lista os grupos sincronizados do WhatsApp.
  status
      Exibe o status da conexão e contadores.
`);
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'ajuda') {
    showHelp();
    return;
  }

  if (cmd === 'status') {
    const data = await api('/api/status');
    console.log('WhatsApp:', data.whatsapp.status);
    if (data.whatsapp.me?.name || data.whatsapp.me?.id) {
      console.log('Conta:', data.whatsapp.me.name || data.whatsapp.me.id);
    }
    console.log('Produtos:', data.counts.products, `(rascunhos: ${data.counts.drafts})`);
    console.log('Fila pendente:', data.counts.pending_posts, `| Enviados: ${data.counts.sent_posts}`);
    console.log('Grupos:', `${data.counts.groups_enabled}/${data.counts.groups_total} habilitados`);
    return;
  }

  if (cmd === 'grupos') {
    const { groups } = await api('/api/groups');
    if (groups.length === 0) {
      console.log('Nenhum grupo sincronizado ainda.');
      return;
    }
    for (const g of groups) {
      console.log(`[${g.enabled ? 'ATIVO' : '     '}] ${g.name} (${g.jid})`);
    }
    return;
  }

  if (cmd === 'fila') {
    const { posts } = await api('/api/posts?status=pending');
    if (posts.length === 0) {
      console.log('A fila está vazia.');
      return;
    }
    for (const p of posts) {
      const dt = new Date(p.scheduled_at).toLocaleString('pt-BR');
      console.log(`#${p.id} | Produto #${p.product_id} | ${dt} | ${p.product_title || 'Sem título'}`);
    }
    return;
  }

  if (cmd === 'import') {
    const filePath = args[1];
    if (!filePath) {
      console.error('Informe o caminho do arquivo CSV. Ex: npm run cli -- import exemplo-produtos.csv');
      process.exit(1);
    }
    const resolved = path.resolve(process.cwd(), filePath);
    if (!fs.existsSync(resolved)) {
      console.error(`Arquivo não encontrado: ${resolved}`);
      process.exit(1);
    }
    const csv = fs.readFileSync(resolved, 'utf8');
    const report = await api('/api/import/csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    });
    console.log(`Importação concluída: ${report.ok} enfileirado(s), ${report.drafts} rascunho(s), ${report.errors.length} erro(s).`);
    for (const e of report.errors) {
      console.log(`  Linha ${e.linha}: ${e.erro}`);
    }
    return;
  }

  if (cmd === 'add') {
    const url = args[1];
    if (!url) {
      console.error('Informe a URL do produto.');
      process.exit(1);
    }

    const { product, message, warnings } = await api('/api/products/preview', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });

    console.log(`Produto #${product.id} criado (${product.status}).`);
    console.log('--- Prévia ---');
    console.log(message);
    console.log('--------------');
    if (warnings?.length) {
      console.log('Avisos:', warnings.join(' | '));
    }

    let when = null;
    if (args.includes('--agora')) {
      when = 'now';
    } else if (args.includes('--fila')) {
      when = 'next';
    } else {
      const idx = args.indexOf('--agendar');
      if (idx !== -1 && args[idx + 1]) {
        const parsed = parseWhenBR(args[idx + 1]);
        when = parsed instanceof Date ? parsed.toISOString() : parsed;
      }
    }

    if (when) {
      const { post } = await api('/api/posts', {
        method: 'POST',
        body: JSON.stringify({ productId: product.id, when }),
      });
      console.log(
        `Post #${post.id} agendado para ${new Date(post.scheduled_at).toLocaleString('pt-BR')} (${post.group_jids.length} grupo(s)).`
      );
    }
    return;
  }

  console.error(`Comando desconhecido: ${cmd}`);
  showHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
