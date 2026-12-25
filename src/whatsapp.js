import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';
import {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  jidNormalizedUser,
} from 'baileys';
import { getDb, ROOT_DIR } from './db.js';

const AUTH_DIR = path.join(ROOT_DIR, 'auth');

export function createWhatsAppClient() {
  let sock = null;
  let reconnectTimer = null;
  const messageListeners = [];
  const botMessageIds = new Set();

  const state = {
    status: 'closed', // 'connecting' | 'qr' | 'open' | 'closed'
    qr: null,
    me: null,
  };

  function trackBotMessage(sent) {
    const id = sent?.key?.id;
    if (!id) return;
    botMessageIds.add(id);
    if (botMessageIds.size > 500) {
      const first = botMessageIds.values().next().value;
      botMessageIds.delete(first);
    }
  }

  async function syncGroups() {
    if (!sock || state.status !== 'open') {
      throw new Error('WhatsApp não está conectado.');
    }
    const participating = await sock.groupFetchAllParticipating();
    const db = getDb();
    const now = new Date().toISOString();
    const upsert = db.prepare(`
      INSERT INTO groups (jid, name, enabled, updated_at)
      VALUES (?, ?, 0, ?)
      ON CONFLICT(jid) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at
    `);

    for (const [jid, meta] of Object.entries(participating || {})) {
      const name = meta?.subject || jid;
      upsert.run(jid, name, now);
    }

    return db.prepare('SELECT * FROM groups ORDER BY enabled DESC, name ASC').all();
  }

  async function start() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    state.status = 'connecting';
    state.qr = null;

    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      version = undefined;
    }

    sock = makeWASocket({
      version,
      auth: authState,
      logger: pino({ level: 'warn' }),
      markOnlineOnConnect: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        state.status = 'qr';
        try {
          state.qr = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
        } catch {
          state.qr = null;
        }
        console.log('\n[whatsapp] Escaneie o QR Code abaixo (ou abra o painel web):');
        qrcodeTerminal.generate(qr, { small: true });
      }

      if (connection === 'open') {
        state.status = 'open';
        state.qr = null;
        state.me = sock.user
          ? {
              id: sock.user.id || null,
              lid: sock.user.lid || null,
              name: sock.user.name || null,
            }
          : null;
        console.log(`[whatsapp] Conectado como ${state.me?.name || state.me?.id || 'usuário'}`);
        syncGroups().catch((err) => console.error('[whatsapp] erro ao sincronizar grupos:', err.message));
      }

      if (connection === 'close') {
        state.status = 'closed';
        state.qr = null;
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;

        if (isLoggedOut) {
          console.warn('[whatsapp] Sessão desconectada (loggedOut). Limpando auth/ para gerar novo QR...');
          try {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
          } catch {
            // ignora
          }
          reconnectTimer = setTimeout(() => {
            start().catch((err) => console.error('[whatsapp] erro ao reiniciar:', err));
          }, 2000);
        } else {
          console.warn(`[whatsapp] Conexão fechada (code=${statusCode}). Reconectando em 5s...`);
          reconnectTimer = setTimeout(() => {
            start().catch((err) => console.error('[whatsapp] erro ao reconectar:', err));
          }, 5000);
        }
      }
    });

    sock.ev.on('messages.upsert', async (event) => {
      if (event.type !== 'notify') return;
      for (const msg of event.messages || []) {
        for (const listener of messageListeners) {
          try {
            await listener(msg);
          } catch (err) {
            console.error('[whatsapp] erro ao processar mensagem:', err);
          }
        }
      }
    });
  }

  async function sendText(jid, text) {
    if (!sock || state.status !== 'open') {
      throw new Error('WhatsApp não está conectado.');
    }
    const sent = await sock.sendMessage(jid, { text: String(text) });
    trackBotMessage(sent);
    return sent;
  }

  async function sendProduct(jid, product, caption) {
    if (!sock || state.status !== 'open') {
      throw new Error('WhatsApp não está conectado.');
    }
    if (product?.image_url) {
      try {
        const sent = await sock.sendMessage(jid, {
          image: { url: product.image_url },
          caption: String(caption),
        });
        trackBotMessage(sent);
        return sent;
      } catch (err) {
        console.warn(`[whatsapp] falha ao enviar imagem (${err.message}); enviando apenas texto.`);
      }
    }
    return sendText(jid, caption);
  }

  return {
    start,
    syncGroups,
    sendText,
    sendProduct,
    getState() {
      return { ...state };
    },
    onMessage(fn) {
      messageListeners.push(fn);
    },
    isBotMessage(id) {
      return Boolean(id && botMessageIds.has(id));
    },
    normalizeJid(jid) {
      try {
        return jidNormalizedUser(jid || '');
      } catch {
        return String(jid || '');
      }
    },
  };
}
