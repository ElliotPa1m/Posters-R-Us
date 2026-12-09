const $ = (sel) => document.querySelector(sel);
const kr = (n) => `${Number(n).toLocaleString('sv-SE')} kr`;
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const state = {
  products: [],
  selected: new Set(),
  lastRequest: null,
};

async function api(url, body) {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Fel ${res.status}`);
  return data;
}

function showMessage(el, text, type = 'ok') {
  el.innerHTML = text ? `<div class="message ${type}">${text}</div>` : '';
}

const currentAction = () => document.querySelector('input[name="action"]:checked').value;

async function loadProducts() {
  const { products } = await api('/api/products');
  state.products = products.filter((p) => !p.isBundle);

  const sizes = [...new Set(state.products.flatMap((p) => p.variants.map((v) => v.options.Storlek)))].filter(Boolean);
  const frames = [...new Set(state.products.flatMap((p) => p.variants.map((v) => v.options.Ram)))].filter(Boolean);
  const seriesCount = {};
  state.products.forEach((p) => p.series.forEach((s) => (seriesCount[s] = (seriesCount[s] ?? 0) + 1)));
  const seriesList = Object.keys(seriesCount).sort();

  $('#size-filters').innerHTML = sizes
    .map((s) => `<label><input type="checkbox" name="size" value="${escapeHtml(s)}" checked /> ${escapeHtml(s)}</label>`)
    .join('');
  $('#frame-filters').innerHTML = frames
    .map((f) => `<label><input type="checkbox" name="frame" value="${escapeHtml(f)}" checked /> ${escapeHtml(f)}</label>`)
    .join('');
  $('#series-filter').innerHTML +=
    seriesList.map((s) => `<option value="${s}">${s} (${seriesCount[s]})</option>`).join('');
  $('#bundle-series').innerHTML = seriesList
    .filter((s) => seriesCount[s] >= 2)
    .map((s) => `<option value="${s}">${s} (${seriesCount[s]} filmer)</option>`)
    .join('');
  $('#bundle-size').innerHTML = sizes.map((s) => `<option>${escapeHtml(s)}</option>`).join('');

  renderProducts();
  renderBundleInfo();
}

function visibleProducts() {
  const q = $('#search').value.trim().toLowerCase();
  const series = $('#series-filter').value;
  const stockBelow = $('#stock-filter').value;
  return state.products.filter((p) => {
    if (q && !p.title.toLowerCase().includes(q)) return false;
    if (series && !p.series.includes(series)) return false;
    if (stockBelow !== '' && !p.variants.some((v) => v.inventoryQuantity < Number(stockBelow))) return false;
    return true;
  });
}

function checkedValues(name) {
  return [...document.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
}

function renderProducts() {
  const rows = visibleProducts();
  $('#product-rows').innerHTML = rows
    .map((p) => {
      const prices = p.variants.map((v) => v.price);
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      return `
        <tr>
          <td><input type="checkbox" data-id="${p.id}" ${state.selected.has(p.id) ? 'checked' : ''} /></td>
          <td>${p.image ? `<img src="${p.image}${p.image.includes('?') ? '&' : '?'}width=80" alt="" loading="lazy" />` : ''}</td>
          <td>${escapeHtml(p.title)}</td>
          <td>${p.series.map((s) => `<span class="tag">${s}</span>`).join('')}</td>
          <td class="num">${min === max ? kr(min) : `${kr(min)}–${kr(max)}`}</td>
          <td class="num">${p.totalInventory}</td>
        </tr>`;
    })
    .join('');

  const allVisibleSelected = rows.length > 0 && rows.every((p) => state.selected.has(p.id));
  $('#select-all').checked = allVisibleSelected;
  updateSelectionSummary();
}

function updateSelectionSummary() {
  const sizes = checkedValues('size');
  const frames = checkedValues('frame');
  const variants = state.products
    .filter((p) => state.selected.has(p.id))
    .flatMap((p) => p.variants)
    .filter((v) => sizes.includes(v.options.Storlek) && frames.includes(v.options.Ram)).length;
  $('#selection-summary').textContent =
    `${state.selected.size} affischer markerade · ${variants} varianter påverkas`;
}

function renderBundleInfo() {
  const series = $('#bundle-series').value;
  const films = state.products.filter((p) => p.series.includes(series)).map((p) => p.title);
  $('#bundle-info').textContent = films.length ? `Ingår: ${films.join(', ')}` : '';
}

function buildRequest() {
  const action = currentAction();
  if (action === 'bundle') {
    return {
      action,
      params: {
        series: $('#bundle-series').value,
        size: $('#bundle-size').value,
        discountPercent: Number($('#bundle-discount').value),
      },
    };
  }

  const filters = { sizes: checkedValues('size'), frames: checkedValues('frame') };
  if (!state.selected.size) throw new Error('Markera minst en affisch');
  if (!filters.sizes.length || !filters.frames.length) throw new Error('Välj minst en storlek och en ramtyp');

  const params =
    action === 'price'
      ? { mode: $('#price-mode').value, value: Number($('#price-value').value), endWith9: $('#price-end9').checked }
      : { mode: $('#inventory-mode').value, value: Number($('#inventory-value').value) };

  return { action, productIds: [...state.selected], filters, params };
}

function diffClass(oldV, newV) {
  return newV > oldV ? 'up' : newV < oldV ? 'down' : '';
}

function renderPreview(plan) {
  const { action, changes } = plan;
  $('#preview-panel').classList.remove('hidden');
  $('#run-message').innerHTML = '';

  if (!changes.length) {
    $('#preview-summary').textContent = 'Inga ändringar – allt har redan de värdena.';
    $('#preview-head').innerHTML = '';
    $('#preview-rows').innerHTML = '';
    $('#run-btn').disabled = true;
    return;
  }
  $('#run-btn').disabled = false;

  if (action === 'bundle') {
    const c = changes[0];
    $('#preview-summary').textContent = `Ny produkt: ${c.productTitle}`;
    $('#preview-head').innerHTML = '<tr><th>Ingår</th><th class="num">Styckpris totalt</th><th class="num">Paketpris</th></tr>';
    $('#preview-rows').innerHTML = `
      <tr>
        <td>${c.components.map(escapeHtml).join('<br>')}</td>
        <td class="num old">${kr(c.oldValue)}</td>
        <td class="num new">${kr(c.newValue)}</td>
      </tr>`;
    if (c.warning) {
      showMessage($('#run-message'), c.warning, 'warn');
      $('#run-btn').disabled = true;
    }
    return;
  }

  const unit = action === 'price' ? kr : (n) => `${n} st`;
  const products = new Set(changes.map((c) => c.productId)).size;
  $('#preview-summary').textContent = `${changes.length} varianter i ${products} ${products === 1 ? 'affisch' : 'affischer'} ändras`;
  $('#preview-head').innerHTML =
    '<tr><th>Affisch</th><th>Variant</th><th class="num">Nu</th><th class="num">Blir</th></tr>';
  $('#preview-rows').innerHTML = changes
    .map(
      (c) => `
      <tr>
        <td>${escapeHtml(c.productTitle)}</td>
        <td>${escapeHtml(c.variantTitle)}${c.locationName ? ` <span class="muted">· ${escapeHtml(c.locationName)}</span>` : ''}</td>
        <td class="num old">${unit(c.oldValue)}</td>
        <td class="num new ${diffClass(c.oldValue, c.newValue)}">${unit(c.newValue)}</td>
      </tr>`
    )
    .join('');
}

async function preview() {
  const btn = $('#preview-btn');
  showMessage($('#form-message'), '');
  try {
    state.lastRequest = buildRequest();
    btn.disabled = true;
    btn.textContent = 'Räknar…';
    const plan = await api('/api/batch/preview', state.lastRequest);
    renderPreview(plan);
    $('#preview-panel').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    showMessage($('#form-message'), escapeHtml(err.message), 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Förhandsgranska';
  }
}

async function run() {
  if (!state.lastRequest) return;
  if (!confirm('Är du säker? Ändringarna skrivs direkt till Shopify.')) return;

  const btn = $('#run-btn');
  btn.disabled = true;
  btn.textContent = 'Kör…';
  try {
    const result = await api('/api/batch/run', state.lastRequest);
    const type = result.status === 'success' ? 'ok' : result.status === 'partial' ? 'warn' : 'err';
    showMessage(
      $('#run-message'),
      `Klart: ${result.okCount} lyckades, ${result.failedCount} misslyckades. ` +
        `<a href="/logs#${result.logId}">Visa loggen →</a>`,
      type
    );
    await loadProducts(); // visa de nya värdena
  } catch (err) {
    showMessage($('#run-message'), escapeHtml(err.message), 'err');
  } finally {
    btn.textContent = 'Kör ändringarna';
  }
}

function onActionChange() {
  const action = currentAction();
  $('#select-panel').classList.toggle('hidden', action === 'bundle');
  $('#bundle-panel').classList.toggle('hidden', action !== 'bundle');
  $('#price-params').classList.toggle('hidden', action !== 'price');
  $('#inventory-params').classList.toggle('hidden', action !== 'inventory');
  $('#bundle-params-note').classList.toggle('hidden', action !== 'bundle');
  $('#preview-panel').classList.add('hidden');
}

$('#action-tabs').addEventListener('change', onActionChange);
['#search', '#series-filter', '#stock-filter'].forEach((s) => $(s).addEventListener('input', renderProducts));
document.addEventListener('change', (e) => {
  if (e.target.name === 'size' || e.target.name === 'frame') updateSelectionSummary();
});

$('#product-rows').addEventListener('change', (e) => {
  const id = e.target.dataset.id;
  if (!id) return;
  e.target.checked ? state.selected.add(id) : state.selected.delete(id);
  renderProducts();
});

$('#select-all').addEventListener('change', (e) => {
  for (const p of visibleProducts()) e.target.checked ? state.selected.add(p.id) : state.selected.delete(p.id);
  renderProducts();
});

$('#bundle-series').addEventListener('change', renderBundleInfo);
$('#preview-btn').addEventListener('click', preview);
$('#run-btn').addEventListener('click', run);
$('#cancel-btn').addEventListener('click', () => $('#preview-panel').classList.add('hidden'));

loadProducts().catch((err) => {
  $('#selection-summary').textContent = `Kunde inte ladda produkter: ${err.message}`;
});