const state = {
  currentProduct: null,
  groups: [],
  settings: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let toastTimer = null;
function showToast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.style.background = isError ? '#991b1b' : '#111827';
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 4000);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Erro HTTP ${res.status}`);
  }
  return data;
}

function formatBRL(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
}

function parsePriceInputBR(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 ? input : null;
  const raw = String(input).trim();
  if (!raw) return null;
  const match = raw.match(/\d[\d.,]*/);
  if (!match) return null;
  let numStr = match[0];
  const hasComma = numStr.includes(',');
  const hasDot = numStr.includes('.');
  if (hasComma && hasDot) {
    if (numStr.lastIndexOf(',') > numStr.lastIndexOf('.')) {
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = numStr.split(',');
    numStr = parts.length === 2 && parts[1].length <= 2 ? `${parts[0]}.${parts[1]}` : numStr.replace(/,/g, '');
  } else if (hasDot) {
    const parts = numStr.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1)) {
      numStr = parts.join('');
    }
  }
  const val = Number(numStr);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

function formatPriceInputBR(v) {
  const n = parsePriceInputBR(v);
  if (n === null) return '';
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Abas
$$('#tabs .tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    $$('#tabs .tab').forEach((b) => b.classList.toggle('active', b === btn));
    $$('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));

    if (target === 'fila') loadPosts();
    if (target === 'grupos') loadGroups();
    if (target === 'config') loadSettings();
    if (target === 'inicio') loadRecentProducts();
    if (target === 'novo') renderPostGroupsCheckboxes();
  });
});

// Status + QR polling
const STATUS_LABELS = {
  open: ['Conectado', 'badge-open'],
  qr: ['Aguardando QR Code', 'badge-qr'],
  connecting: ['Conectando...', 'badge-muted'],
  closed: ['Desconectado', 'badge-error'],
  disabled: ['WhatsApp desativado', 'badge-muted'],
};

async function refreshStatus() {
  try {
    const data = await api('/api/status');
    const wa = data.whatsapp;
    const [label, cls] = STATUS_LABELS[wa.status] || [wa.status, 'badge-muted'];

    const badge = $('#wa-badge');
    badge.textContent = `WhatsApp: ${label}`;
    badge.className = `badge ${cls}`;

    $('#stat-wa-status').textContent = label;
    $('#stat-wa-me').textContent = wa.me?.name || wa.me?.id || '';
    $('#stat-groups').textContent = `${data.counts.groups_enabled} / ${data.counts.groups_total}`;
    $('#stat-pending').textContent = data.counts.pending_posts;
    $('#stat-sent').textContent = data.counts.sent_posts;
    $('#stat-products').textContent = `${data.counts.products} (${data.counts.drafts})`;

    const qrCard = $('#qr-card');
    if (wa.status === 'qr' && wa.hasQr) {
      const qrData = await api('/api/whatsapp/qr');
      if (qrData.qr) {
        $('#qr-img').src = qrData.qr;
        qrCard.classList.remove('hidden');
      }
    } else {
      qrCard.classList.add('hidden');
    }
  } catch {
    // ignora falha momentânea de polling
  }
}

async function loadRecentProducts() {
  try {
    const { products } = await api('/api/products');
    const tbody = $('#recent-products-body');
    if (!products.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">Nenhum produto cadastrado ainda.</td></tr>';
      return;
    }
    tbody.innerHTML = products
      .slice(0, 20)
      .map(
        (p) => `
      <tr>
        <td>#${p.id}</td>
        <td>${escapeHtml(p.store)}</td>
        <td>${escapeHtml(p.title || '(sem título)')}</td>
        <td>${formatBRL(p.price)}</td>
        <td>${p.status === 'ready' ? 'Pronto' : 'Rascunho'}</td>
        <td>
          <button class="btn btn-sm" onclick="window.editProductFromList(${p.id})">Editar</button>
          <button class="btn btn-sm btn-danger" onclick="window.deleteProductFromList(${p.id})">Excluir</button>
        </td>
      </tr>`
      )
      .join('');
    window._recentProducts = products;
  } catch (err) {
    showToast(err.message, true);
  }
}

window.editProductFromList = async (id) => {
  const prod = (window._recentProducts || []).find((p) => p.id === id);
  if (!prod) return;
  openProductEditor(prod);
  // Muda para aba Novo produto
  $$('#tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'novo'));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-novo'));
  await updateLivePreview();
};

window.deleteProductFromList = async (id) => {
  if (!confirm(`Excluir produto #${id}?`)) return;
  try {
    await api(`/api/products/${id}`, { method: 'DELETE' });
    showToast(`Produto #${id} excluído.`);
    loadRecentProducts();
    refreshStatus();
  } catch (err) {
    showToast(err.message, true);
  }
};

// Novo produto
$('#form-preview').addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = $('#input-url').value.trim();
  if (!url) return;
  const btn = $('#btn-fetch-url');
  btn.disabled = true;
  btn.textContent = 'Buscando...';

  try {
    const data = await api('/api/products/preview', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
    openProductEditor(data.product, data.message, data.warnings);
    showToast(`Produto #${data.product.id} carregado.`);
    refreshStatus();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Buscar dados';
  }
});

function openProductEditor(product, message = '', warnings = []) {
  state.currentProduct = product;
  $('#editor-wrap').classList.remove('hidden');
  $('#prod-id').value = product.id;
  $('#edit-prod-id').textContent = `#${product.id} (${product.status === 'ready' ? 'Pronto' : 'Rascunho'})`;
  $('#prod-title').value = product.title || '';
  $('#prod-price').value = formatPriceInputBR(product.price);
  $('#prod-old-price').value = formatPriceInputBR(product.old_price);
  $('#prod-link').value = product.affiliate_url || product.original_url || '';
  $('#prod-image').value = product.image_url || '';
  $('#prod-coupon').value = product.coupon || '';
  $('#prod-store').value = product.store || 'outro';
  $('#prod-note').value = product.note || '';

  const warnBox = $('#preview-warnings');
  if (warnings && warnings.length) {
    warnBox.textContent = warnings.join(' • ');
    warnBox.classList.remove('hidden');
  } else {
    warnBox.classList.add('hidden');
  }

  updatePreviewImage(product.image_url);
  if (message) {
    $('#preview-message').textContent = message;
  }
  renderPostGroupsCheckboxes();
}

function updatePreviewImage(url) {
  const wrap = $('#preview-image-wrap');
  if (url) {
    $('#preview-img').src = url;
    wrap.classList.remove('hidden');
  } else {
    wrap.classList.add('hidden');
  }
}

function collectEditorProduct() {
  return {
    title: $('#prod-title').value.trim(),
    price: $('#prod-price').value.trim(),
    old_price: $('#prod-old-price').value.trim(),
    affiliate_url: $('#prod-link').value.trim(),
    image_url: $('#prod-image').value.trim(),
    coupon: $('#prod-coupon').value.trim(),
    store: $('#prod-store').value,
    note: $('#prod-note').value.trim(),
  };
}

let previewTimer = null;
async function updateLivePreview() {
  const prod = collectEditorProduct();
  updatePreviewImage(prod.image_url);
  try {
    const data = await api('/api/message/render', {
      method: 'POST',
      body: JSON.stringify({ product: prod }),
    });
    $('#preview-message').textContent = data.message;
  } catch {
    // ignora
  }
}

['#prod-title', '#prod-price', '#prod-old-price', '#prod-link', '#prod-image', '#prod-coupon', '#prod-store', '#prod-note'].forEach(
  (sel) => {
    $(sel).addEventListener('input', () => {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(updateLivePreview, 200);
    });
  }
);

['#prod-price', '#prod-old-price'].forEach((sel) => {
  $(sel).addEventListener('blur', () => {
    const el = $(sel);
    const formatted = formatPriceInputBR(el.value);
    if (formatted) el.value = formatted;
  });
});

async function saveCurrentProduct() {
  const id = $('#prod-id').value;
  if (!id) throw new Error('Nenhum produto carregado.');
  const payload = collectEditorProduct();
  const data = await api(`/api/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  state.currentProduct = data.product;
  $('#prod-price').value = formatPriceInputBR(data.product.price);
  $('#prod-old-price').value = formatPriceInputBR(data.product.old_price);
  $('#edit-prod-id').textContent = `#${data.product.id} (${data.product.status === 'ready' ? 'Pronto' : 'Rascunho'})`;
  $('#preview-message').textContent = data.message;
  return data.product;
}

$('#btn-save-product').addEventListener('click', async () => {
  try {
    await saveCurrentProduct();
    showToast('Alterações salvas.');
  } catch (err) {
    showToast(err.message, true);
  }
});

function getSelectedPostGroups() {
  const checked = $$('#post-groups-list input[type="checkbox"]:checked').map((i) => i.value);
  return checked.length ? checked : undefined;
}

async function scheduleCurrentProduct(when) {
  try {
    const prod = await saveCurrentProduct();
    const { post } = await api('/api/posts', {
      method: 'POST',
      body: JSON.stringify({
        productId: prod.id,
        when,
        groupJids: getSelectedPostGroups(),
      }),
    });
    showToast(`Post #${post.id} agendado para ${formatDateTime(post.scheduled_at)}.`);
    refreshStatus();
  } catch (err) {
    showToast(err.message, true);
  }
}

$('#btn-send-now').addEventListener('click', () => scheduleCurrentProduct('now'));
$('#btn-send-queue').addEventListener('click', () => scheduleCurrentProduct('next'));
$('#btn-send-schedule').addEventListener('click', () => {
  const val = $('#input-schedule-dt').value;
  if (!val) {
    showToast('Escolha a data e hora para agendar.', true);
    return;
  }
  const iso = new Date(val).toISOString();
  scheduleCurrentProduct(iso);
});

// Fila
async function loadPosts() {
  try {
    const status = $('#filter-post-status').value;
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    const { posts } = await api(`/api/posts${qs}`);
    const tbody = $('#posts-body');
    if (!posts.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">Nenhum post encontrado.</td></tr>';
      return;
    }
    tbody.innerHTML = posts
      .map(
        (p) => `
      <tr>
        <td>#${p.id}</td>
        <td>#${p.product_id} ${escapeHtml(p.product_title || 'Sem título')}</td>
        <td>${formatDateTime(p.scheduled_at)}</td>
        <td>${p.group_jids.length} grupo(s)</td>
        <td>${escapeHtml(p.status)}${p.error ? `<br><small class="muted">${escapeHtml(p.error)}</small>` : ''}</td>
        <td>
          ${
            p.status === 'pending'
              ? `<button class="btn btn-sm btn-danger" onclick="window.cancelPostItem(${p.id})">Cancelar</button>`
              : '—'
          }
        </td>
      </tr>`
      )
      .join('');
  } catch (err) {
    showToast(err.message, true);
  }
}

window.cancelPostItem = async (id) => {
  try {
    await api(`/api/posts/${id}/cancel`, { method: 'POST' });
    showToast(`Post #${id} cancelado.`);
    loadPosts();
    refreshStatus();
  } catch (err) {
    showToast(err.message, true);
  }
};

$('#filter-post-status').addEventListener('change', loadPosts);
$('#btn-refresh-posts').addEventListener('click', loadPosts);

// Grupos
async function loadGroups() {
  try {
    const { groups } = await api('/api/groups');
    state.groups = groups;
    const tbody = $('#groups-body');
    if (!groups.length) {
      tbody.innerHTML = '<tr><td colspan="3" class="muted">Nenhum grupo sincronizado ainda.</td></tr>';
      return;
    }
    tbody.innerHTML = groups
      .map(
        (g) => `
      <tr>
        <td>
          <input type="checkbox" ${g.enabled ? 'checked' : ''}
            onchange="window.toggleGroup('${encodeURIComponent(g.jid)}', this.checked)" />
        </td>
        <td>${escapeHtml(g.name)}</td>
        <td class="muted"><code>${escapeHtml(g.jid)}</code></td>
      </tr>`
      )
      .join('');
    renderPostGroupsCheckboxes();
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderPostGroupsCheckboxes() {
  const box = $('#post-groups-list');
  const enabled = state.groups.filter((g) => g.enabled);
  if (!enabled.length) {
    box.innerHTML = '<small class="muted">Nenhum grupo habilitado ainda (configure na aba Grupos).</small>';
    return;
  }
  box.innerHTML = enabled
    .map(
      (g) => `
    <label class="checkbox-inline">
      <input type="checkbox" value="${escapeHtml(g.jid)}" checked />
      <span>${escapeHtml(g.name)}</span>
    </label>`
    )
    .join('');
}

window.toggleGroup = async (encodedJid, enabled) => {
  try {
    await api(`/api/groups/${encodedJid}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    });
    showToast(enabled ? 'Grupo habilitado.' : 'Grupo desabilitado.');
    loadGroups();
    refreshStatus();
  } catch (err) {
    showToast(err.message, true);
  }
};

$('#btn-sync-groups').addEventListener('click', async () => {
  try {
    await api('/api/groups/sync', { method: 'POST' });
    showToast('Grupos sincronizados.');
    loadGroups();
    refreshStatus();
  } catch (err) {
    showToast(err.message, true);
  }
});

// Ofertas
$('#form-deals').addEventListener('submit', async (e) => {
  e.preventDefault();
  const keyword = $('#input-deals-keyword').value.trim();
  const container = $('#deals-results');
  container.innerHTML = '<p class="muted">Buscando ofertas...</p>';
  try {
    const { items } = await api(`/api/deals/search?keyword=${encodeURIComponent(keyword)}`);
    if (!items.length) {
      container.innerHTML = '<p class="muted">Nenhuma oferta encontrada.</p>';
      return;
    }
    window._dealItems = items;
    container.innerHTML = items
      .map(
        (item, idx) => `
      <div class="deal-card">
        ${item.image_url ? `<img src="${escapeHtml(item.image_url)}" alt="" />` : ''}
        <div class="deal-title">${escapeHtml(item.title)}</div>
        <div class="deal-price">
          ${formatBRL(item.price)}
          ${item.discount ? `<small class="muted">(-${item.discount}%)</small>` : ''}
        </div>
        <div class="actions-bar">
          <button class="btn btn-sm btn-success" onclick="window.useDeal(${idx}, 'now')">Enviar agora</button>
          <button class="btn btn-sm btn-primary" onclick="window.useDeal(${idx}, 'next')">Pôr na fila</button>
        </div>
      </div>`
      )
      .join('');
  } catch (err) {
    container.innerHTML = `<div class="alert alert-warn">${escapeHtml(err.message)}</div>`;
  }
});

window.useDeal = async (idx, when) => {
  const item = (window._dealItems || [])[idx];
  if (!item) return;
  try {
    const { product } = await api('/api/products/preview', {
      method: 'POST',
      body: JSON.stringify({
        url: item.url || item.affiliate_url,
        skipScrape: true,
        title: item.title,
        price: item.price,
        old_price: item.old_price,
        image_url: item.image_url,
        affiliate_url: item.affiliate_url,
      }),
    });
    const { post } = await api('/api/posts', {
      method: 'POST',
      body: JSON.stringify({ productId: product.id, when }),
    });
    showToast(`Oferta enfileirada (Post #${post.id}).`);
    refreshStatus();
  } catch (err) {
    showToast(err.message, true);
  }
};

// CSV
$('#input-csv-file').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    $('#input-csv-text').value = String(reader.result || '');
  };
  reader.readAsText(file, 'utf-8');
});

$('#btn-import-csv').addEventListener('click', async () => {
  const csv = $('#input-csv-text').value.trim();
  if (!csv) {
    showToast('Selecione ou cole um CSV primeiro.', true);
    return;
  }
  const btn = $('#btn-import-csv');
  btn.disabled = true;
  btn.textContent = 'Importando...';
  try {
    const report = await api('/api/import/csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    });
    const box = $('#csv-report');
    const errs = report.errors.map((e) => `Linha ${e.linha}: ${e.erro}`).join('\n');
    box.className = 'alert alert-info mt-12';
    box.style.whiteSpace = 'pre-wrap';
    box.textContent = `Importação finalizada: ${report.ok} enfileirado(s), ${report.drafts} rascunho(s), ${report.errors.length} erro(s).${errs ? `\n\nDetalhes:\n${errs}` : ''}`;
    box.classList.remove('hidden');
    refreshStatus();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Importar CSV';
  }
});

// Configurações
async function loadSettings() {
  try {
    const { settings } = await api('/api/settings');
    state.settings = settings;
    $('#cfg-amazon-tag').value = settings.amazon_tag || '';
    $('#cfg-magalu-store').value = settings.magalu_store || '';
    $('#cfg-ml-tool').value = settings.ml_matt_tool || '';
    $('#cfg-ml-word').value = settings.ml_matt_word || '';
    $('#cfg-shopee-id').value = settings.shopee_app_id || '';
    $('#cfg-shopee-secret').value = settings.shopee_secret || '';
    $('#cfg-template').value = settings.template || '';
    $('#cfg-interval').value = settings.interval_min ?? 30;
    $('#cfg-active-start').value = settings.active_start || '08:00';
    $('#cfg-active-end').value = settings.active_end || '22:00';
    $('#cfg-delay-min').value = settings.group_delay_min_sec ?? 15;
    $('#cfg-delay-max').value = settings.group_delay_max_sec ?? 45;
    $('#cfg-daily-limit').value = settings.daily_limit_per_group ?? 20;
    $('#cfg-dedupe-days').value = settings.dedupe_days ?? 3;
    $('#cfg-deals-auto').checked = Boolean(settings.deals_auto_enabled);
    $('#cfg-deals-keywords').value = Array.isArray(settings.deals_keywords)
      ? settings.deals_keywords.join(', ')
      : '';
    $('#cfg-deals-per-day').value = settings.deals_per_day ?? 5;
    $('#cfg-deals-min-discount').value = settings.deals_min_discount ?? 20;
  } catch (err) {
    showToast(err.message, true);
  }
}

$('#form-settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        amazon_tag: $('#cfg-amazon-tag').value,
        magalu_store: $('#cfg-magalu-store').value,
        ml_matt_tool: $('#cfg-ml-tool').value,
        ml_matt_word: $('#cfg-ml-word').value,
        shopee_app_id: $('#cfg-shopee-id').value,
        shopee_secret: $('#cfg-shopee-secret').value,
        template: $('#cfg-template').value,
        interval_min: Number($('#cfg-interval').value),
        active_start: $('#cfg-active-start').value,
        active_end: $('#cfg-active-end').value,
        group_delay_min_sec: Number($('#cfg-delay-min').value),
        group_delay_max_sec: Number($('#cfg-delay-max').value),
        daily_limit_per_group: Number($('#cfg-daily-limit').value),
        dedupe_days: Number($('#cfg-dedupe-days').value),
        deals_auto_enabled: $('#cfg-deals-auto').checked,
        deals_keywords: $('#cfg-deals-keywords').value,
        deals_per_day: Number($('#cfg-deals-per-day').value),
        deals_min_discount: Number($('#cfg-deals-min-discount').value),
      }),
    });
    showToast('Configurações salvas.');
  } catch (err) {
    showToast(err.message, true);
  }
});

// Inicialização
refreshStatus();
loadRecentProducts();
loadGroups();
setInterval(refreshStatus, 5000);
