import path from 'node:path';
import express from 'express';
import { getDb, ROOT_DIR } from '../db.js';
import { getSettings, updateSettings } from '../config.js';
import {
  createFromUrl,
  deleteProduct,
  getProductById,
  listProducts,
  updateProduct,
} from '../product-service.js';
import { renderMessage } from '../message.js';
import { cancelPost, enqueue, listPosts } from '../scheduler.js';
import { importCsv } from '../csv-import.js';
import { listDealProviders, searchDeals } from '../deals/index.js';

export function createWebServer({ whatsapp, port = 3000 } = {}) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const publicDir = path.join(ROOT_DIR, 'public');
  app.use(express.static(publicDir));

  // Status geral
  app.get('/api/status', (_req, res) => {
    try {
      const db = getDb();
      const waState = whatsapp
        ? whatsapp.getState()
        : { status: 'disabled', qr: null, me: null };

      const counts = {
        products: Number(db.prepare('SELECT COUNT(*) AS c FROM products').get().c),
        drafts: Number(db.prepare("SELECT COUNT(*) AS c FROM products WHERE status = 'draft'").get().c),
        pending_posts: Number(
          db.prepare("SELECT COUNT(*) AS c FROM posts WHERE status IN ('pending', 'sending')").get().c
        ),
        sent_posts: Number(db.prepare("SELECT COUNT(*) AS c FROM posts WHERE status = 'sent'").get().c),
        groups_total: Number(db.prepare('SELECT COUNT(*) AS c FROM groups').get().c),
        groups_enabled: Number(
          db.prepare('SELECT COUNT(*) AS c FROM groups WHERE enabled = 1').get().c
        ),
      };

      res.json({
        whatsapp: {
          status: waState.status,
          hasQr: Boolean(waState.qr),
          me: waState.me,
        },
        counts,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/whatsapp/qr', (_req, res) => {
    const waState = whatsapp
      ? whatsapp.getState()
      : { status: 'disabled', qr: null, me: null };
    res.json({ status: waState.status, qr: waState.qr });
  });

  // Produtos
  app.post('/api/products/preview', async (req, res) => {
    try {
      const { url, ...overrides } = req.body || {};
      if (!url) {
        return res.status(400).json({ error: 'Informe a URL do produto.' });
      }
      const { product, warnings } = await createFromUrl(url, overrides);
      const settings = getSettings();
      const message = renderMessage(product, settings.template);
      res.status(201).json({ product, message, warnings });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/products', (_req, res) => {
    try {
      res.json({ products: listProducts(100) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/products/:id', (req, res) => {
    try {
      const updated = updateProduct(req.params.id, req.body || {});
      if (!updated) {
        return res.status(404).json({ error: 'Produto não encontrado.' });
      }
      const message = renderMessage(updated, getSettings().template);
      res.json({ product: updated, message });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/products/:id', (req, res) => {
    try {
      const ok = deleteProduct(req.params.id);
      if (!ok) {
        return res.status(404).json({ error: 'Produto não encontrado.' });
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Posts / Fila
  app.post('/api/posts', (req, res) => {
    try {
      const { productId, when = 'next', groupJids } = req.body || {};
      if (!productId) {
        return res.status(400).json({ error: 'Informe productId.' });
      }
      const post = enqueue(productId, { when, groupJids });
      res.status(201).json({ post });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/posts', (req, res) => {
    try {
      const status = req.query.status ? String(req.query.status) : null;
      res.json({ posts: listPosts(status, 150) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/posts/:id/cancel', (req, res) => {
    try {
      const ok = cancelPost(req.params.id);
      if (!ok) {
        return res
          .status(400)
          .json({ error: 'Post não encontrado ou não pode mais ser cancelado.' });
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Grupos
  app.get('/api/groups', (_req, res) => {
    try {
      const db = getDb();
      const groups = db.prepare('SELECT * FROM groups ORDER BY enabled DESC, name ASC').all();
      res.json({ groups });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/groups/sync', async (_req, res) => {
    try {
      if (!whatsapp || whatsapp.getState().status !== 'open') {
        return res.status(400).json({ error: 'WhatsApp não está conectado.' });
      }
      const groups = await whatsapp.syncGroups();
      res.json({ groups });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/groups/:jid', (req, res) => {
    try {
      const jid = decodeURIComponent(req.params.jid);
      const enabled = req.body?.enabled ? 1 : 0;
      const db = getDb();
      const info = db
        .prepare('UPDATE groups SET enabled = ?, updated_at = ? WHERE jid = ?')
        .run(enabled, new Date().toISOString(), jid);
      if (info.changes === 0) {
        return res.status(404).json({ error: 'Grupo não encontrado.' });
      }
      const group = db.prepare('SELECT * FROM groups WHERE jid = ?').get(jid);
      res.json({ group });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Configurações
  app.get('/api/settings', (_req, res) => {
    try {
      res.json({ settings: getSettings() });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/settings', (req, res) => {
    try {
      const settings = updateSettings(req.body || {});
      res.json({ settings });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Render de mensagem
  app.post('/api/message/render', (req, res) => {
    try {
      const { productId, product: inlineProduct, template } = req.body || {};
      const prod = productId ? getProductById(productId) : inlineProduct;
      if (!prod) {
        return res.status(404).json({ error: 'Produto não encontrado.' });
      }
      const tpl = template ?? getSettings().template;
      res.json({ message: renderMessage(prod, tpl) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Importação CSV
  app.post('/api/import/csv', async (req, res) => {
    try {
      const { csv, groupJids } = req.body || {};
      if (!csv) {
        return res.status(400).json({ error: 'Envie o conteúdo CSV no campo "csv".' });
      }
      const report = await importCsv(csv, { groupJids });
      res.json(report);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Ofertas
  app.get('/api/deals/providers', (_req, res) => {
    res.json({ providers: listDealProviders() });
  });

  app.get('/api/deals/search', async (req, res) => {
    try {
      const keyword = String(req.query.keyword || '').trim();
      const limit = Number(req.query.limit || 20);
      const items = await searchDeals({ keyword, limit });
      res.json({ items });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Middleware de erro padrão
  app.use((err, _req, res, _next) => {
    res.status(500).json({ error: err?.message || 'Erro interno do servidor.' });
  });

  let server = null;

  return {
    app,
    start() {
      return new Promise((resolve) => {
        server = app.listen(port, '127.0.0.1', () => {
          console.log(`[web] Painel disponível em http://127.0.0.1:${port}`);
          resolve(server);
        });
      });
    },
    stop() {
      return new Promise((resolve) => {
        if (!server) return resolve();
        server.close(() => resolve());
      });
    },
  };
}
