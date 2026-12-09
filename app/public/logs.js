const $ = (sel) => document.querySelector(sel);
const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STATUS_TEXT = {
  success: 'Lyckad',
  partial: 'Delvis',
  failed: 'Misslyckad',
  running: 'Pågår',
  noop: 'Inget att göra',
};

const MODE_TEXT = {
  percent: (v) => `${v > 0 ? '+' : ''}${v} %`,
  amount: (v) => `${v > 0 ? '+' : ''}${v} kr`,
  set: (v) => `sätt till ${v}`,
  adjust: (v) => `${v > 0 ? '+' : ''}${v} st`,
};

const time = (d) => new Date(d).toLocaleString('sv-SE');

function describeParams(log) {
  const p = log.params ?? {};
  if (log.action === 'bundle') return `serie: ${p.series}, ${p.size}, −${p.discountPercent} %`;
  const parts = [MODE_TEXT[p.mode]?.(p.value) ?? ''];
  if (p.endWith9) parts.push('slutar på 9');
  const f = log.filters ?? {};
  if (f.sizes?.length) parts.push(f.sizes.join('/'));
  if (f.frames?.length) parts.push(f.frames.join('/'));
  return parts.filter(Boolean).join(' · ');
}

function formatValue(log, v) {
  if (v === undefined || v === null) return '';
  return log.action === 'inventory' ? `${v} st` : `${Number(v).toLocaleString('sv-SE')} kr`;
}

async function loadLogs() {
  const res = await fetch('/api/logs');
  const logs = await res.json();
  if (!res.ok) throw new Error(logs.error);

  $('#log-rows').innerHTML = logs.length
    ? logs
        .map(
          (l) => `
      <tr class="log-row" data-id="${l._id}">
        <td>${time(l.createdAt)}</td>
        <td>${escapeHtml(l.label)}</td>
        <td>${escapeHtml(describeParams(l))}</td>
        <td class="num">${l.okCount ?? 0}/${l.changeCount ?? 0}</td>
        <td class="num">${l.durationMs ?? ''}</td>
        <td><span class="status ${l.status}">${STATUS_TEXT[l.status] ?? l.status}</span></td>
      </tr>`
        )
        .join('')
    : '<tr><td colspan="6" class="muted">Inga körningar ännu.</td></tr>';
}

async function showLog(id) {
  const res = await fetch(`/api/logs/${id}`);
  const log = await res.json();
  if (!res.ok) return;

  $('#detail-panel').classList.remove('hidden');
  $('#detail-title').textContent = `${log.label} – ${time(log.createdAt)}`;
  $('#detail-summary').textContent =
    `${log.okCount ?? 0} lyckade · ${log.failedCount ?? 0} misslyckade · ${describeParams(log)} · logg-id ${log._id}`;
  $('#detail-error').innerHTML = log.error ? `<div class="message err">${escapeHtml(log.error)}</div>` : '';

  $('#detail-rows').innerHTML = (log.changes ?? [])
    .map((c) => {
      const variant = log.action === 'bundle' ? c.components?.join(', ') : c.variantTitle + (c.locationName ? ` · ${c.locationName}` : '');
      const result = c.ok
        ? `<span class="status success">OK</span>${c.warning ? ` <span class="muted">${escapeHtml(c.warning)}</span>` : ''}`
        : `<span class="status failed">Fel</span> <span class="muted">${escapeHtml(c.error ?? 'ej körd')}</span>`;
      return `
        <tr>
          <td>${escapeHtml(c.productTitle)}</td>
          <td>${escapeHtml(variant)}</td>
          <td class="num old">${formatValue(log, c.oldValue)}</td>
          <td class="num new">${formatValue(log, c.newValue)}</td>
          <td>${result}</td>
        </tr>`;
    })
    .join('');

  history.replaceState(null, '', `#${id}`);
  $('#detail-panel').scrollIntoView({ behavior: 'smooth' });
}

$('#log-rows').addEventListener('click', (e) => {
  const row = e.target.closest('.log-row');
  if (row) showLog(row.dataset.id);
});

await loadLogs().catch((err) => {
  $('#log-rows').innerHTML = `<tr><td colspan="6">Kunde inte ladda loggar: ${escapeHtml(err.message)}</td></tr>`;
});

if (location.hash.length > 1) showLog(location.hash.slice(1));