import { getDb } from './db.js';
import { getSettings } from './config.js';
import { createFromUrl, getProductById, updateProduct } from './product-service.js';
import { renderMessage } from './message.js';
import { cancelPost, enqueue, listPosts } from './scheduler.js';
import { parsePriceBR } from './scraper/generic.js';

function digitsOnly(str) {
  return String(str || '').replace(/\D/g, '');
}

function getOwnerNumbers() {
  return String(process.env.OWNER_NUMBERS || '')
    .split(',')
    .map((s) => digitsOnly(s))
    .filter(Boolean);
}

function extractMessageText(message) {
  if (!message) return '';
  if (message.conversation) return message.conversation;
  if (message.extendedTextMessage?.text) return message.extendedTextMessage.text;
  if (message.imageMessage?.caption) return message.imageMessage.caption;
  if (message.videoMessage?.caption) return message.videoMessage.caption;
  return '';
}

function extractFirstUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s]+/i);
  return m ? m[0].replace(/[),.;]+$/, '') : null;
}

function parseScheduleArgs(timeStr, dateStr) {
  const tm = String(timeStr || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!tm) return null;
  const h = Number(tm[1]);
  const min = Number(tm[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;

  const now = new Date();
  const target = new Date(now.getTime());
  target.setSeconds(0, 0);

  if (dateStr) {
    const dm = String(dateStr).match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
    if (!dm) return null;
    const day = Number(dm[1]);
    const month = Number(dm[2]) - 1;
    let year = dm[3] ? Number(dm[3]) : now.getFullYear();
    if (year < 100) year += 2000;
    target.setFullYear(year, month, day);
    target.setHours(h, min, 0, 0);
  } else {
    target.setHours(h, min, 0, 0);
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
  }

  return Number.isNaN(target.getTime()) ? null : target;
}

function formatLocalDateTime(iso) {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function createCommandHandler(whatsapp) {
  function isAuthorized(msg) {
    const remoteJid = msg?.key?.remoteJid || '';
    if (!remoteJid || remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') {
      return false;
    }

    const me = whatsapp.getState().me || {};
    const normRemote = whatsapp.normalizeJid(remoteJid);
    const normMyId = me.id ? whatsapp.normalizeJid(me.id) : '';
    const normMyLid = me.lid ? whatsapp.normalizeJid(me.lid) : '';

    // (a) Mensagem enviada por mim no chat "conversar comigo"
    if (msg.key.fromMe) {
      if (normRemote && (normRemote === normMyId || normRemote === normMyLid)) {
        return true;
      }
      // Também compara dígitos caso haja diferença de domínio @s.whatsapp.net vs @lid
      const remoteDigits = digitsOnly(normRemote.split('@')[0]);
      const myDigits = digitsOnly(normMyId.split('@')[0]);
      if (remoteDigits && myDigits && remoteDigits === myDigits) {
        return true;
      }
      return false;
    }

    // (b) Remetente listado em OWNER_NUMBERS
    const owners = getOwnerNumbers();
    if (owners.length === 0) return false;
    const senderRaw = msg.key.participant || remoteJid;
    const senderDigits = digitsOnly(senderRaw.split('@')[0]);
    return owners.some((o) => senderDigits === o || senderDigits.endsWith(o) || o.endsWith(senderDigits));
  }

  async function reply(jid, text) {
    // Nunca começar resposta com '!' para evitar qualquer risco de loop
    const safeText = String(text || '').replace(/^!+/, '');
    await whatsapp.sendText(jid, safeText);
  }

  async function handle(msg) {
    if (!msg?.key || !msg.message) return;
    if (whatsapp.isBotMessage(msg.key.id)) return;
    if (!isAuthorized(msg)) return;

    const jid = msg.key.remoteJid;
    const text = extractMessageText(msg.message).trim();
    if (!text) return;

    try {
      // Comandos iniciados com '!'
      if (text.startsWith('!')) {
        await handleBangCommand(jid, text);
        return;
      }

      // Mensagem com URL -> cadastrar produto e mostrar prévia
      const url = extractFirstUrl(text);
      if (url) {
        await reply(jid, 'Buscando informações do produto...');
        const { product, warnings } = await createFromUrl(url);
        const settings = getSettings();
        const preview = renderMessage(product, settings.template);

        const lines = [
          `Prévia do produto #${product.id}:`,
          '---',
          preview,
          '---',
        ];

        if (product.status === 'draft') {
          const faltando = [];
          if (!product.title) faltando.push('título');
          if (!product.affiliate_url) faltando.push('link');
          lines.push(
            `Atenção: produto salvo como rascunho (falta: ${faltando.join(', ') || 'dados'}).`
          );
          lines.push(
            `Complete pelo painel web ou usando: !titulo ${product.id} Nome do produto e !preco ${product.id} 99,90`
          );
        } else {
          lines.push(
            `Produto #${product.id} pronto. Responda:\n!agora ${product.id}\n!fila ${product.id}\n!agendar ${product.id} 18:30`
          );
        }

        if (warnings.length > 0) {
          lines.push(`Avisos: ${warnings.join(' ')}`);
        }

        await reply(jid, lines.join('\n\n'));
      }
    } catch (err) {
      await reply(jid, `Erro: ${err?.message || 'falha ao processar comando.'}`);
    }
  }

  async function handleBangCommand(jid, text) {
    const parts = text.trim().split(/\s+/);
    const cmd = parts[0].toLowerCase();

    if (cmd === '!ajuda' || cmd === '!help') {
      await reply(
        jid,
        [
          'Comandos disponíveis:',
          '• Envie qualquer link de produto para criar e ver a prévia.',
          '• !agora ID — envia o produto imediatamente para os grupos habilitados',
          '• !fila ID — adiciona o produto no próximo horário livre da fila',
          '• !agendar ID HH:MM [dd/mm] — agenda para um horário específico',
          '• !titulo ID Novo título — edita o título do produto',
          '• !preco ID 99,90 — edita o preço do produto',
          '• !fila — lista os posts pendentes na fila',
          '• !grupos — lista os grupos habilitados',
          '• !cancelar POSTID — cancela um post pendente da fila',
        ].join('\n')
      );
      return;
    }

    if (cmd === '!grupos') {
      const db = getDb();
      const rows = db.prepare('SELECT jid, name FROM groups WHERE enabled = 1 ORDER BY name ASC').all();
      if (rows.length === 0) {
        await reply(jid, 'Nenhum grupo habilitado no momento. Habilite pelo painel web.');
        return;
      }
      const list = rows.map((g, idx) => `${idx + 1}. ${g.name}`).join('\n');
      await reply(jid, `Grupos habilitados (${rows.length}):\n${list}`);
      return;
    }

    if (cmd === '!fila' && parts.length === 1) {
      const pending = listPosts('pending', 15);
      if (pending.length === 0) {
        await reply(jid, 'A fila está vazia.');
        return;
      }
      const list = pending
        .map(
          (p) =>
            `Post #${p.id} | Produto #${p.product_id} (${p.product_title || 'Sem título'}) — ${formatLocalDateTime(
              p.scheduled_at
            )}`
        )
        .join('\n');
      await reply(jid, `Fila pendente (${pending.length}):\n${list}`);
      return;
    }

    if (cmd === '!agora') {
      const id = Number(parts[1]);
      if (!id) {
        await reply(jid, 'Uso: !agora ID_DO_PRODUTO');
        return;
      }
      const post = enqueue(id, { when: 'now' });
      await reply(
        jid,
        `Post #${post.id} criado para envio imediato em ${post.group_jids.length} grupo(s).`
      );
      return;
    }

    if (cmd === '!fila') {
      const id = Number(parts[1]);
      if (!id) {
        await reply(jid, 'Uso: !fila ID_DO_PRODUTO (ou só !fila para listar)');
        return;
      }
      const post = enqueue(id, { when: 'next' });
      await reply(
        jid,
        `Post #${post.id} adicionado à fila para ${formatLocalDateTime(post.scheduled_at)} (${post.group_jids.length} grupo(s)).`
      );
      return;
    }

    if (cmd === '!agendar') {
      const id = Number(parts[1]);
      const date = parseScheduleArgs(parts[2], parts[3]);
      if (!id || !date) {
        await reply(jid, 'Uso: !agendar ID HH:MM [dd/mm]');
        return;
      }
      const post = enqueue(id, { when: date });
      await reply(
        jid,
        `Post #${post.id} agendado para ${formatLocalDateTime(post.scheduled_at)} (${post.group_jids.length} grupo(s)).`
      );
      return;
    }

    if (cmd === '!cancelar') {
      const postId = Number(parts[1]);
      if (!postId) {
        await reply(jid, 'Uso: !cancelar ID_DO_POST');
        return;
      }
      const ok = cancelPost(postId);
      await reply(
        jid,
        ok
          ? `Post #${postId} cancelado com sucesso.`
          : `Não foi possível cancelar o post #${postId} (não encontrado ou já enviado).`
      );
      return;
    }

    if (cmd === '!titulo') {
      const id = Number(parts[1]);
      const newTitle = parts.slice(2).join(' ').trim();
      if (!id || !newTitle) {
        await reply(jid, 'Uso: !titulo ID Novo título do produto');
        return;
      }
      const updated = updateProduct(id, { title: newTitle });
      if (!updated) {
        await reply(jid, `Produto #${id} não encontrado.`);
        return;
      }
      await reply(
        jid,
        `Título do produto #${id} atualizado. Status: ${updated.status === 'ready' ? 'pronto' : 'rascunho'}.`
      );
      return;
    }

    if (cmd === '!preco' || cmd === '!preço') {
      const id = Number(parts[1]);
      const price = parsePriceBR(parts[2]);
      if (!id || price === null) {
        await reply(jid, 'Uso: !preco ID 99,90');
        return;
      }
      const updated = updateProduct(id, { price });
      if (!updated) {
        await reply(jid, `Produto #${id} não encontrado.`);
        return;
      }
      const preview = renderMessage(updated, getSettings().template);
      await reply(jid, `Preço do produto #${id} atualizado.\n\nPrévia:\n${preview}`);
      return;
    }

    await reply(jid, 'Comando não reconhecido. Envie !ajuda para ver as opções.');
  }

  return { handle };
}
