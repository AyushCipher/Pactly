import { esc, markdown } from './markdown.js';
import { totals, money } from './proposals.js';

const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
const fmtTime = (iso) => iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
function ago(iso) {
  if (!iso) return '';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

const STATUS_LABEL = { draft: 'Draft', sent: 'Sent', viewed: 'Viewed', accepted: 'Accepted', declined: 'Declined' };
const badge = (s) => `<span class="badge b-${s}">${STATUS_LABEL[s] || s}</span>`;

export function layout({ title, body, user, wide = false, bodyClass = '', head = '' }) {
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/static/app.css">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%231d4d3c'/><path d='M9 17l5 5 9-11' stroke='white' stroke-width='3.5' fill='none' stroke-linecap='round' stroke-linejoin='round'/></svg>">
${head}</head><body class="${bodyClass}">
${user ? `<header class="topbar"><div class="wrap ${wide ? 'wide' : ''}">
  <a class="logo" href="/dashboard"><span class="mark">✓</span>Pactly</a>
  <nav><a href="/dashboard">Proposals</a><a href="/connect">Connect Claude</a>
  <form method="post" action="/logout"><button class="linkbtn">Sign out</button></form></nav>
</div></header>` : ''}
${body}
</body></html>`;
}

export function landingPage() {
  return layout({ title: 'Pactly: proposals your clients sign', bodyClass: 'landing', body: `
<header class="topbar plain"><div class="wrap"><a class="logo" href="/"><span class="mark">✓</span>Pactly</a>
<nav><a href="/login">Sign in</a><a class="btn small" href="/signup">Start free</a></nav></div></header>
<main class="wrap hero">
  <p class="eyebrow">For freelancers & small agencies</p>
  <h1>Tell Claude about the call.<br>Your client gets a proposal they can sign.</h1>
  <p class="lead">Paste your call notes into Claude. Pactly turns its draft into a live proposal page with pricing,
  an Accept button, and alerts when your client opens it. You never pay for AI: your own Claude plan does the writing.</p>
  <div class="cta"><a class="btn" href="/signup">Create your workspace</a><a class="btn ghost" href="/login?demo=1">Try the demo account</a></div>
  <div class="steps">
    <div><b>1. Ask Claude</b><p>"Write a proposal for Acme from these notes: website redesign, 6 weeks, $12k."</p></div>
    <div><b>2. Edit in Pactly</b><p>Tweak the scope, prices and terms in a simple editor. Totals and tax update as you type.</p></div>
    <div><b>3. Send one link</b><p>Your client reads it on any device, and clicks Accept. You see every view and the signature.</p></div>
  </div>
</main>` });
}

export function authPage({ mode, error = '', next = '', demo = false }) {
  const isLogin = mode === 'login';
  return layout({ title: isLogin ? 'Sign in · Pactly' : 'Create account · Pactly', bodyClass: 'authbg', body: `
<main class="authcard">
  <a class="logo" href="/"><span class="mark">✓</span>Pactly</a>
  <h1>${isLogin ? 'Sign in' : 'Create your workspace'}</h1>
  ${error ? `<p class="error">${esc(error)}</p>` : ''}
  <form method="post" action="/${mode}">
    <input type="hidden" name="next" value="${esc(next)}">
    ${isLogin ? '' : `<label>Your name<input name="name" required></label>
    <label>Business name <span class="muted">(optional)</span><input name="company"></label>`}
    <label>Email<input type="email" name="email" required value="${demo ? 'demo@pactly.app' : ''}"></label>
    <label>Password<input type="password" name="password" required minlength="6" value="${demo ? 'pactly-demo' : ''}"></label>
    <button class="btn full">${isLogin ? 'Sign in' : 'Create account'}</button>
  </form>
  <p class="muted small">${isLogin ? `No account? <a href="/signup">Create one</a> · Demo: demo@pactly.app / pactly-demo`
    : 'Already have one? <a href="/login">Sign in</a>'}</p>
</main>` });
}

export function dashboardPage({ user, proposals, stamp }) {
  const by = (s) => proposals.filter((p) => p.status === s);
  const sum = (arr) => arr.reduce((a, p) => a + totals(p).total, 0);
  const cur = proposals[0]?.currency || 'USD';
  const open = [...by('sent'), ...by('viewed')];
  const rows = proposals.map((p) => {
    const t = totals(p);
    return `<a class="row" href="/proposals/${p.id}">
      <div class="r-main"><div class="r-title">${esc(p.title)}</div>
        <div class="r-sub">${esc([p.clientName, p.clientCompany].filter(Boolean).join(' · ') || 'No client yet')}
        ${p.source === 'claude' ? '<span class="from-claude">from Claude</span>' : ''}</div></div>
      <div class="r-amt">${money(t.total, p.currency)}</div>
      <div class="r-views">${p.views ? `${p.views} view${p.views > 1 ? 's' : ''}` : '<span class="muted">—</span>'}</div>
      <div class="r-status">${badge(p.status)}</div>
      <div class="r-time muted">${ago(p.updatedAt)}</div>
    </a>`;
  }).join('');
  return layout({ title: 'Proposals · Pactly', user, body: `
<main class="wrap">
  <div class="pagehead"><div><h1>Proposals</h1><p class="muted">Hi ${esc(user.name)}. New proposals from Claude show up here automatically.</p></div>
  <form method="post" action="/proposals/new"><button class="btn">+ New proposal</button></form></div>
  <div class="stats">
    <div><span>Open pipeline</span><b>${money(sum(open), cur)}</b><small>${open.length} awaiting signature</small></div>
    <div><span>Won</span><b>${money(sum(by('accepted')), cur)}</b><small>${by('accepted').length} accepted</small></div>
    <div><span>Drafts</span><b>${by('draft').length}</b><small>not shared yet</small></div>
    <div><span>Win rate</span><b>${(() => { const d = by('accepted').length + by('declined').length; return d ? Math.round(100 * by('accepted').length / d) + '%' : '—'; })()}</b><small>of decided proposals</small></div>
  </div>
  ${proposals.length ? `<div class="table">${rows}</div>` : `
  <div class="empty"><h2>No proposals yet</h2><p>Connect Claude, then ask it: <i>"Write a proposal for Acme Co. from these notes…"</i></p>
  <a class="btn" href="/connect">Connect Claude</a></div>`}
</main>
<script>
  // Live refresh: when Claude creates or edits something, this page updates by itself.
  let stamp = ${JSON.stringify(stamp)};
  setInterval(async () => {
    try { const r = await fetch('/api/stamp'); const j = await r.json(); if (j.stamp !== stamp) location.reload(); } catch {}
  }, 4000);
</script>` });
}

export function editorPage({ user, p, baseUrl }) {
  const locked = p.status === 'accepted';
  const link = `${baseUrl}/p/${p.id}`;
  const activity = (p.activity || []).slice(0, 25).map((a) =>
    `<li><span class="dot d-${a.type}"></span><div><b>${esc(a.detail || a.type)}</b><small>${fmtTime(a.at)}</small></div></li>`).join('');
  return layout({ title: `${p.title} · Pactly`, user, wide: true, body: `
<main class="wrap wide editor-wrap">
  <div class="editor-head">
    <div><a class="muted small" href="/dashboard">← All proposals</a>
      <div class="title-line">${badge(p.status)} ${p.source === 'claude' ? '<span class="from-claude">drafted by Claude</span>' : ''}<span id="savestate" class="muted small"></span></div></div>
    <div class="actions">
      <a class="btn ghost" href="/p/${p.id}" target="_blank">Preview</a>
      ${locked ? '' : p.status === 'draft'
        ? `<button class="btn" id="publish">Share with client</button>`
        : `<button class="btn ghost" id="unpublish">Turn off link</button>`}
    </div>
  </div>
  ${p.status !== 'draft' ? `<div class="sharebox"><span>Client link</span><input readonly value="${esc(link)}" id="sharelink"><button class="btn small" id="copy">Copy</button></div>` : ''}
  ${locked ? `<div class="notice ok">Accepted by <b>${esc(p.acceptance.name)}</b> on ${fmtDate(p.acceptance.at)} for ${money(p.acceptance.total, p.currency)}. This proposal is locked. <form method="post" action="/proposals/${p.id}/duplicate" style="display:inline"><button class="linkbtn">Duplicate it</button></form> to make a new version.</div>` : ''}
  ${p.status === 'declined' ? `<div class="notice warn">Declined${p.decline?.name ? ' by ' + esc(p.decline.name) : ''}${p.decline?.reason ? `: “${esc(p.decline.reason)}”` : ''}. Edit and share again to send a revised version.</div>` : ''}
  <div class="editor-grid">
    <form id="form" class="card editor ${locked ? 'locked' : ''}" autocomplete="off">
      <fieldset ${locked ? 'disabled' : ''}>
      <input class="title-input" name="title" value="${esc(p.title)}" placeholder="Proposal title">
      <div class="grid2">
        <label>Client name<input name="clientName" value="${esc(p.clientName)}"></label>
        <label>Client company<input name="clientCompany" value="${esc(p.clientCompany)}"></label>
        <label>Client email<input name="clientEmail" type="email" value="${esc(p.clientEmail)}"></label>
        <label>Prepared by<input name="preparedBy" value="${esc(p.preparedBy)}"></label>
      </div>
      <label>Summary<textarea name="summary" rows="3" placeholder="One or two sentences on the outcome you'll deliver">${esc(p.summary)}</textarea></label>

      <h3>Sections <span class="muted small">Markdown: **bold**, - bullets, ## heading</span></h3>
      <div id="sections"></div>
      <button type="button" class="btn ghost small" id="addSection">+ Add section</button>

      <h3>Pricing</h3>
      <div class="items-head"><span>Item</span><span>Qty</span><span>Unit price</span><span>Amount</span><span></span></div>
      <div id="items"></div>
      <button type="button" class="btn ghost small" id="addItem">+ Add line item</button>
      <div class="grid3 money-opts">
        <label>Currency<input name="currency" value="${esc(p.currency)}" maxlength="3"></label>
        <label>Discount (amount)<input name="discount" type="number" step="0.01" min="0" value="${p.discount || 0}"></label>
        <label>Tax %<input name="taxRate" type="number" step="0.01" min="0" value="${p.taxRate || 0}"></label>
      </div>
      <div class="totals" id="totals"></div>

      <div class="grid2">
        <label>Valid until<input name="validUntil" type="date" value="${esc(p.validUntil)}"></label>
      </div>
      <label>Terms<textarea name="terms" rows="4">${esc(p.terms)}</textarea></label>
      </fieldset>
      ${locked ? '' : `<div class="savebar"><button class="btn" type="submit">Save changes</button>
        <button type="button" class="linkbtn danger" id="delete">Delete proposal</button></div>`}
    </form>
    <aside class="card side">
      <h3>Activity</h3>
      <div class="kpis"><div><b>${p.views || 0}</b><span>client views</span></div><div><b>${p.lastViewedAt ? ago(p.lastViewedAt) : '—'}</b><span>last opened</span></div></div>
      <ul class="feed">${activity}</ul>
    </aside>
  </div>
</main>
<script>window.PROPOSAL = ${JSON.stringify({ id: p.id, sections: p.sections, lineItems: p.lineItems, locked }).replace(/</g, '\\u003c')};</script>
<script src="/static/editor.js"></script>` });
}

export function publicPage({ p, owner, isOwner, justActed = '' }) {
  const t = totals(p);
  const expired = p.validUntil && p.status !== 'accepted' && new Date(p.validUntil + 'T23:59:59') < new Date();
  const canAct = !isOwner && ['sent', 'viewed'].includes(p.status) && !expired;
  const items = p.lineItems.map((i) => `<tr><td>${esc(i.description)}</td><td class="num">${i.quantity}</td>
    <td class="num">${money(i.unitPrice, p.currency)}</td><td class="num">${money(i.quantity * i.unitPrice, p.currency)}</td></tr>`).join('');
  return layout({ title: `${p.title} · Proposal`, bodyClass: 'doc', body: `
${isOwner ? `<div class="ownerbar">${p.status === 'draft' ? 'Preview only: this draft is not visible to your client yet.' : 'You are viewing your own proposal. Your views are not counted.'} <a href="/proposals/${p.id}">Back to editor</a></div>` : ''}
<main class="paper">
  <div class="doc-top"><span class="from">${esc(p.preparedBy || owner?.name || '')}</span><span class="muted">${p.publishedAt ? fmtDate(p.publishedAt) : ''}</span></div>
  <p class="eyebrow">Proposal${p.clientCompany || p.clientName ? ' for ' + esc(p.clientCompany || p.clientName) : ''}</p>
  <h1>${esc(p.title)}</h1>
  ${p.summary ? `<p class="summary">${esc(p.summary)}</p>` : ''}
  ${p.sections.map((s) => `<section>${s.heading ? `<h2>${esc(s.heading)}</h2>` : ''}<div class="md">${markdown(s.body)}</div></section>`).join('')}
  ${p.lineItems.length ? `<section><h2>Investment</h2>
  <table class="price"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
  <tbody>${items}</tbody><tfoot>
  ${t.discount || t.tax ? `<tr><td colspan="3">Subtotal</td><td class="num">${money(t.subtotal, p.currency)}</td></tr>` : ''}
  ${t.discount ? `<tr><td colspan="3">Discount</td><td class="num">−${money(t.discount, p.currency)}</td></tr>` : ''}
  ${t.tax ? `<tr><td colspan="3">Tax (${p.taxRate}%)</td><td class="num">${money(t.tax, p.currency)}</td></tr>` : ''}
  <tr class="grand"><td colspan="3">Total</td><td class="num">${money(t.total, p.currency)}</td></tr></tfoot></table></section>` : ''}
  ${p.terms ? `<section><h2>Terms</h2><div class="md small">${markdown(p.terms)}</div></section>` : ''}
  ${p.validUntil ? `<p class="muted small">${expired ? 'This proposal expired on' : 'This proposal is valid until'} ${fmtDate(p.validUntil + 'T12:00:00')}.</p>` : ''}

  <section class="decision" id="decision">
  ${p.status === 'accepted' ? `<div class="signed"><div class="seal">✓</div><div><b>Accepted by ${esc(p.acceptance.name)}</b>
     <span>${fmtTime(p.acceptance.at)} · ${money(p.acceptance.total, p.currency)}</span>
     ${justActed === 'accepted' ? `<p>Thank you! ${esc(p.preparedBy || 'The sender')} has been notified and will be in touch about next steps.</p>` : ''}</div></div>`
  : p.status === 'declined' ? `<div class="notice warn">This proposal was declined. ${justActed === 'declined' ? 'Thanks for letting us know.' : ''}</div>`
  : canAct ? `<h2>Ready to go ahead?</h2>
    <form method="post" action="/p/${p.id}/accept" class="accept">
      <div class="grid2"><label>Your full name<input name="name" required placeholder="Type your name to sign"></label>
      <label>Email<input name="email" type="email" value="${esc(p.clientEmail)}"></label></div>
      <label class="check"><input type="checkbox" required> <span>I accept this proposal${p.lineItems.length ? ` for <b>${money(t.total, p.currency)}</b>` : ''} and its terms.</span></label>
      <button class="btn big">Accept proposal</button>
    </form>
    <details class="declinebox"><summary>Not the right fit?</summary>
      <form method="post" action="/p/${p.id}/decline"><label>Your name<input name="name"></label>
      <label>What would need to change? <span class="muted">(optional)</span><textarea name="reason" rows="2"></textarea></label>
      <button class="btn ghost small">Decline proposal</button></form></details>`
  : expired ? `<div class="notice warn">This proposal has expired. Please contact ${esc(p.preparedBy || 'the sender')} for an updated version.</div>`
  : isOwner ? `<div class="notice">Your client will see the Accept button here.</div>` : ''}
  </section>
</main>
<footer class="docfoot">Sent with <a href="/">Pactly</a></footer>` });
}

export function connectPage({ user, baseUrl, demo = false }) {
  const url = `${baseUrl}/mcp/${user.apiKey}`;
  return layout({ title: 'Connect Claude · Pactly', user, body: `
<main class="wrap narrow">
  <h1>Connect Claude</h1>
  <p class="lead">Pactly has no AI inside. Your own Claude plan writes the proposals; this link lets Claude save them to your workspace.</p>
  <div class="card">
    <h3>Your private connector URL</h3>
    <div class="sharebox"><input readonly value="${esc(url)}" id="mcpurl"><button class="btn small" onclick="navigator.clipboard.writeText(document.getElementById('mcpurl').value);this.textContent='Copied'">Copy</button></div>
    ${demo ? `<p class="muted small">This is the shared demo workspace, so its URL is fixed. Create your own account to get a private URL.</p>`
    : `<p class="muted small">Treat it like a password: anyone with it can create proposals in your workspace.
    <form method="post" action="/connect/rotate" style="display:inline" onsubmit="return confirm('The old URL will stop working. Continue?')"><button class="linkbtn">Generate a new URL</button></form></p>`}
  </div>
  <div class="card">
    <h3>Add it to Claude (about 1 minute)</h3>
    <ol class="howto">
      <li>Open <b>claude.ai</b> → <b>Settings</b> → <b>Connectors</b>.</li>
      <li>Click <b>Add custom connector</b>. Name: <code>Pactly</code>. URL: paste the URL above. Leave OAuth fields empty. Click <b>Add</b>.</li>
      <li>In a new chat, open the <b>+</b> / tools menu and make sure <b>Pactly</b> is switched on.</li>
      <li>Try: <i>"Write a proposal for Priya at Brightside Dental from my notes: new website, booking widget, 5 weeks, budget around $8k. Save it to Pactly."</i></li>
    </ol>
    <p class="muted small">Works with any MCP client that supports remote servers (Streamable HTTP), including Claude Desktop and Claude Code:
    <code>claude mcp add --transport http pactly ${esc(url)}</code></p>
  </div>
  <div class="card">
    <h3>What Claude can do in Pactly</h3>
    <ul class="tools">
      <li><code>create_proposal</code> Save a new proposal (scope, pricing, terms)</li>
      <li><code>list_proposals</code> See every proposal, its status and views</li>
      <li><code>get_proposal</code> Read one proposal and its activity</li>
      <li><code>update_proposal</code> Revise any part of a proposal</li>
      <li><code>share_proposal</code> Get the client link</li>
    </ul>
  </div>
</main>` });
}

export function notFoundPage(user) {
  return layout({ title: 'Not found · Pactly', user, body: `<main class="wrap narrow"><h1>Not found</h1><p>This page or proposal doesn't exist, or the link has been turned off.</p></main>` });
}
