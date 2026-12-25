import { getDb } from './db.js';
import { getSettings } from './config.js';
import { getProductById } from './product-service.js';
import { renderMessage } from './message.js';

function parseHHMM(str, fallbackH, fallbackM) {
  const m = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { h: fallbackH, m: fallbackM };
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return { h, m: min };
}

export function isWithinActiveWindow(date, settings = {}) {
  const start = parseHHMM(settings.active_start, 8, 0);
  const end = parseHHMM(settings.active_end, 22, 0);
  const startMin = start.h * 60 + start.m;
  const endMin = end.h * 60 + end.m;

  if (startMin === endMin) return true;

  const curMin = date.getHours() * 60 + date.getMinutes();
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  // Janela que cruza a meia-noite (ex: 22:00 - 06:00)
  return curMin >= startMin || curMin < endMin;
}

export function computeNextSlot(lastIso, nowDate = new Date(), settings = {}) {
  const intervalMin = Math.max(1, Number(settings.interval_min ?? 30));
  const start = parseHHMM(settings.active_start, 8, 0);
  const end = parseHHMM(settings.active_end, 22, 0);
  const startMin = start.h * 60 + start.m;
  const endMin = end.h * 60 + end.m;

  const now = new Date(nowDate.getTime());
  let candidate = new Date(now.getTime());

  if (lastIso) {
    const last = new Date(lastIso);
    if (!Number.isNaN(last.getTime())) {
      const afterLast = new Date(last.getTime() + intervalMin * 60 * 1000);
      if (afterLast.getTime() > candidate.getTime()) {
        candidate = afterLast;
      }
    }
  }

  if (startMin === endMin) {
    return candidate;
  }

  const curMin = candidate.getHours() * 60 + candidate.getMinutes();

  if (startMin < endMin) {
    if (curMin < startMin) {
      candidate.setHours(start.h, start.m, 0, 0);
    } else if (curMin >= endMin) {
      candidate.setDate(candidate.getDate() + 1);
      candidate.setHours(start.h, start.m, 0, 0);
    }
  } else {
    // Janela cruza meia-noite: fora da janela é entre endMin e startMin
    if (curMin >= endMin && curMin < startMin) {
      candidate.setHours(start.h, start.m, 0, 0);
    }
  }

  return candidate;
}

export function getEnabledGroupJids() {
  const db = getDb();
  return db
    .prepare('SELECT jid FROM groups WHERE enabled = 1 ORDER BY name ASC')
    .all()
    .map((r) => r.jid);
}

export function enqueue(productId, options = {}) {
  const { when = 'next', groupJids, source = 'manual' } = options;
  const product = getProductById(productId);
  if (!product) {
    throw new Error(`Produto #${productId} não encontrado.`);
  }
  if (product.status !== 'ready') {
    throw new Error(
      `Produto #${productId} está incompleto (rascunho). Preencha título e link antes de agendar.`
    );
  }

  const targetGroups =
    Array.isArray(groupJids) && groupJids.length > 0 ? groupJids : getEnabledGroupJids();

  if (targetGroups.length === 0) {
    throw new Error('Nenhum grupo habilitado. Habilite ao menos um grupo na aba Grupos.');
  }

  const db = getDb();
  const settings = getSettings();
  let scheduledAt;
  let isImmediate = 0;

  if (when === 'now') {
    scheduledAt = new Date().toISOString();
    isImmediate = 1;
  } else if (when === 'next') {
    const lastRow = db
      .prepare(
        `SELECT scheduled_at FROM posts
         WHERE status IN ('pending', 'sending') AND is_immediate = 0
         ORDER BY scheduled_at DESC LIMIT 1`
      )
      .get();
    const nextDate = computeNextSlot(lastRow?.scheduled_at || null, new Date(), settings);
    scheduledAt = nextDate.toISOString();
  } else {
    const d = when instanceof Date ? when : new Date(when);
    if (Number.isNaN(d.getTime())) {
      throw new Error('Data/hora de agendamento inválida.');
    }
    scheduledAt = d.toISOString();
  }

  const createdAt = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO posts (product_id, group_jids, scheduled_at, status, is_immediate, source, created_at)
       VALUES (?, ?, ?, 'pending', ?, ?, ?)`
    )
    .run(
      Number(productId),
      JSON.stringify(targetGroups),
      scheduledAt,
      isImmediate,
      source,
      createdAt
    );

  return getPostById(Number(info.lastInsertRowid));
}

export function getPostById(id) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT po.*, pr.title AS product_title, pr.store AS product_store, pr.price AS product_price, pr.affiliate_url
       FROM posts po
       LEFT JOIN products pr ON pr.id = po.product_id
       WHERE po.id = ?`
    )
    .get(Number(id));
  if (!row) return null;
  return formatPostRow(row);
}

function formatPostRow(row) {
  let groupJids = [];
  try {
    groupJids = JSON.parse(row.group_jids || '[]');
  } catch {
    groupJids = [];
  }
  return {
    ...row,
    group_jids: groupJids,
  };
}

export function listPosts(status = null, limit = 100) {
  const db = getDb();
  let rows;
  if (status) {
    rows = db
      .prepare(
        `SELECT po.*, pr.title AS product_title, pr.store AS product_store, pr.price AS product_price, pr.affiliate_url
         FROM posts po
         LEFT JOIN products pr ON pr.id = po.product_id
         WHERE po.status = ?
         ORDER BY po.scheduled_at ASC, po.id DESC
         LIMIT ?`
      )
      .all(status, Number(limit));
  } else {
    rows = db
      .prepare(
        `SELECT po.*, pr.title AS product_title, pr.store AS product_store, pr.price AS product_price, pr.affiliate_url
         FROM posts po
         LEFT JOIN products pr ON pr.id = po.product_id
         ORDER BY
           CASE WHEN po.status IN ('pending', 'sending') THEN 0 ELSE 1 END,
           po.scheduled_at DESC
         LIMIT ?`
      )
      .all(Number(limit));
  }
  return rows.map(formatPostRow);
}

export function cancelPost(id) {
  const db = getDb();
  const info = db
    .prepare(`UPDATE posts SET status = 'canceled' WHERE id = ? AND status = 'pending'`)
    .run(Number(id));
  return info.changes > 0;
}

export function recoverStuckPosts() {
  const db = getDb();
  const info = db.prepare(`UPDATE posts SET status = 'pending' WHERE status = 'sending'`).run();
  return info.changes;
}

function startOfTodayIso() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function countSentTodayForGroup(groupJid) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM send_log
       WHERE group_jid = ? AND status = 'sent' AND sent_at >= ?`
    )
    .get(groupJid, startOfTodayIso());
  return Number(row?.cnt || 0);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelayMs(minSec, maxSec) {
  const lo = Math.max(0, Number(minSec ?? 15));
  const hi = Math.max(lo, Number(maxSec ?? 45));
  const sec = lo + Math.random() * (hi - lo);
  return Math.round(sec * 1000);
}

export function createScheduler(whatsapp) {
  let timer = null;
  let processing = false;

  async function tick() {
    if (processing) return;
    if (!whatsapp || whatsapp.getState().status !== 'open') return;

    processing = true;
    try {
      const db = getDb();
      const settings = getSettings();
      const now = new Date();
      const nowIso = now.toISOString();
      const inWindow = isWithinActiveWindow(now, settings);

      // Posts imediatos ignoram janela ativa; posts agendados só saem dentro da janela
      const postRow = inWindow
        ? db
            .prepare(
              `SELECT * FROM posts
               WHERE status = 'pending' AND scheduled_at <= ?
               ORDER BY is_immediate DESC, scheduled_at ASC, id ASC
               LIMIT 1`
            )
            .get(nowIso)
        : db
            .prepare(
              `SELECT * FROM posts
               WHERE status = 'pending' AND is_immediate = 1 AND scheduled_at <= ?
               ORDER BY scheduled_at ASC, id ASC
               LIMIT 1`
            )
            .get(nowIso);

      if (!postRow) return;

      db.prepare(`UPDATE posts SET status = 'sending' WHERE id = ?`).run(postRow.id);

      const product = getProductById(postRow.product_id);
      if (!product) {
        db.prepare(`UPDATE posts SET status = 'failed', error = ? WHERE id = ?`).run(
          'Produto removido antes do envio.',
          postRow.id
        );
        return;
      }

      let groupJids = [];
      try {
        groupJids = JSON.parse(postRow.group_jids || '[]');
      } catch {
        groupJids = [];
      }

      const caption = renderMessage(product, settings.template);
      const insertLog = db.prepare(
        `INSERT INTO send_log (post_id, group_jid, status, error, sent_at) VALUES (?, ?, ?, ?, ?)`
      );

      let sentCount = 0;
      let failedCount = 0;
      let skippedCount = 0;
      const errors = [];

      for (let i = 0; i < groupJids.length; i++) {
        const jid = groupJids[i];
        const sentToday = countSentTodayForGroup(jid);
        const dailyLimit = Number(settings.daily_limit_per_group ?? 20);

        if (dailyLimit > 0 && sentToday >= dailyLimit) {
          skippedCount++;
          insertLog.run(
            postRow.id,
            jid,
            'skipped',
            `Limite diário (${dailyLimit}) atingido`,
            new Date().toISOString()
          );
          errors.push(`${jid}: limite diário atingido`);
          continue;
        }

        try {
          await whatsapp.sendProduct(jid, product, caption);
          sentCount++;
          insertLog.run(postRow.id, jid, 'sent', null, new Date().toISOString());
        } catch (err) {
          failedCount++;
          const msg = err?.message || 'Erro ao enviar mensagem';
          insertLog.run(postRow.id, jid, 'failed', msg, new Date().toISOString());
          errors.push(`${jid}: ${msg}`);
        }

        if (i < groupJids.length - 1) {
          const delayMs = randomDelayMs(settings.group_delay_min_sec, settings.group_delay_max_sec);
          await sleep(delayMs);
        }
      }

      let finalStatus = 'failed';
      if (sentCount === groupJids.length && groupJids.length > 0) {
        finalStatus = 'sent';
      } else if (sentCount > 0 && (failedCount > 0 || skippedCount > 0)) {
        finalStatus = 'partial';
      }

      db.prepare(`UPDATE posts SET status = ?, sent_at = ?, error = ? WHERE id = ?`).run(
        finalStatus,
        new Date().toISOString(),
        errors.length > 0 ? errors.join(' | ') : null,
        postRow.id
      );
    } catch (err) {
      console.error('[scheduler] erro no loop:', err);
    } finally {
      processing = false;
    }
  }

  return {
    start() {
      recoverStuckPosts();
      if (timer) return;
      timer = setInterval(() => {
        tick().catch((err) => console.error('[scheduler] erro:', err));
      }, 20_000);
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    tick,
  };
}
