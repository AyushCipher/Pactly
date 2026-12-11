(() => {
  const P = window.PROPOSAL;
  const form = document.getElementById('form');
  const secBox = document.getElementById('sections');
  const itemBox = document.getElementById('items');
  const state = document.getElementById('savestate');
  let sections = P.sections.map((s) => ({ ...s }));
  let items = P.lineItems.map((i) => ({ ...i }));
  let dirty = false;

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const fmt = (n) => {
    const cur = (form.currency.value || 'USD').toUpperCase();
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }).format(n); }
    catch { return cur + ' ' + n.toFixed(2); }
  };
  const markDirty = () => { dirty = true; state.textContent = 'Unsaved changes'; };

  function renderSections() {
    secBox.innerHTML = sections.map((s, i) => `
      <div class="sec" data-i="${i}">
        <div class="sec-top"><input data-f="heading" value="${esc(s.heading)}" placeholder="Section heading">
          <span class="sec-tools"><button type="button" data-a="up" title="Move up">↑</button><button type="button" data-a="down" title="Move down">↓</button><button type="button" data-a="del" title="Remove">✕</button></span></div>
        <textarea data-f="body" rows="${Math.min(14, Math.max(3, (s.body.match(/\n/g) || []).length + 2))}">${esc(s.body)}</textarea>
      </div>`).join('') || '<p class="muted small">No sections yet.</p>';
  }
  function renderItems() {
    itemBox.innerHTML = items.map((it, i) => `
      <div class="item" data-i="${i}">
        <input data-f="description" value="${esc(it.description)}" placeholder="Description">
        <input data-f="quantity" type="number" step="any" min="0" value="${it.quantity}">
        <input data-f="unitPrice" type="number" step="any" min="0" value="${it.unitPrice}">
        <span class="amt">${fmt(it.quantity * it.unitPrice)}</span>
        <button type="button" data-a="del" title="Remove">✕</button>
      </div>`).join('');
    renderTotals();
  }
  function renderTotals() {
    const sub = items.reduce((s, i) => s + (+i.quantity || 0) * (+i.unitPrice || 0), 0);
    const disc = Math.min(+form.discount.value || 0, sub);
    const tax = (sub - disc) * (+form.taxRate.value || 0) / 100;
    document.getElementById('totals').innerHTML =
      (disc || tax ? `<div><span>Subtotal</span><b>${fmt(sub)}</b></div>` : '') +
      (disc ? `<div><span>Discount</span><b>−${fmt(disc)}</b></div>` : '') +
      (tax ? `<div><span>Tax</span><b>${fmt(tax)}</b></div>` : '') +
      `<div class="grand"><span>Total</span><b>${fmt(sub - disc + tax)}</b></div>`;
  }

  secBox.addEventListener('input', (e) => {
    const row = e.target.closest('.sec'); if (!row) return;
    sections[row.dataset.i][e.target.dataset.f] = e.target.value; markDirty();
  });
  secBox.addEventListener('click', (e) => {
    const a = e.target.dataset.a; if (!a) return;
    const i = +e.target.closest('.sec').dataset.i;
    if (a === 'del') sections.splice(i, 1);
    if (a === 'up' && i > 0) [sections[i - 1], sections[i]] = [sections[i], sections[i - 1]];
    if (a === 'down' && i < sections.length - 1) [sections[i + 1], sections[i]] = [sections[i], sections[i + 1]];
    renderSections(); markDirty();
  });
  itemBox.addEventListener('input', (e) => {
    const row = e.target.closest('.item'); if (!row) return;
    const f = e.target.dataset.f;
    items[row.dataset.i][f] = f === 'description' ? e.target.value : +e.target.value;
    row.querySelector('.amt').textContent = fmt(items[row.dataset.i].quantity * items[row.dataset.i].unitPrice);
    renderTotals(); markDirty();
  });
  itemBox.addEventListener('click', (e) => {
    if (e.target.dataset.a !== 'del') return;
    items.splice(+e.target.closest('.item').dataset.i, 1); renderItems(); markDirty();
  });
  document.getElementById('addSection').onclick = () => { sections.push({ heading: '', body: '' }); renderSections(); markDirty(); };
  document.getElementById('addItem').onclick = () => { items.push({ description: '', quantity: 1, unitPrice: 0 }); renderItems(); markDirty(); };
  form.addEventListener('input', (e) => {
    if (['discount', 'taxRate', 'currency'].includes(e.target.name)) { renderItems(); }
    if (e.target.name) markDirty();
  });

  async function api(path, method = 'POST', body) {
    const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Request failed');
    return j;
  }
  async function save() {
    const f = Object.fromEntries(new FormData(form));
    const body = { ...f, sections, lineItems: items.filter((i) => i.description.trim()) };
    state.textContent = 'Saving…';
    try { await api(`/api/proposals/${P.id}`, 'PUT', body); dirty = false; state.textContent = 'Saved ✓'; }
    catch (err) { state.textContent = ''; alert(err.message); throw err; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });

  const pub = document.getElementById('publish');
  if (pub) pub.onclick = async () => { if (dirty) await save(); await api(`/api/proposals/${P.id}/publish`); location.reload(); };
  const unpub = document.getElementById('unpublish');
  if (unpub) unpub.onclick = async () => { if (confirm('Your client will no longer be able to open the link. Continue?')) { await api(`/api/proposals/${P.id}/unpublish`); location.reload(); } };
  const del = document.getElementById('delete');
  if (del) del.onclick = async () => { if (confirm('Delete this proposal permanently?')) { await api(`/api/proposals/${P.id}`, 'DELETE'); location.href = '/dashboard'; } };
  const copy = document.getElementById('copy');
  if (copy) copy.onclick = () => { navigator.clipboard.writeText(document.getElementById('sharelink').value); copy.textContent = 'Copied'; };
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  renderSections(); renderItems();
  if (P.locked) document.querySelectorAll('#sections button, #items button, #addSection, #addItem').forEach((b) => (b.disabled = true));
})();
