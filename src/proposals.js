// Proposal model: shared by the web editor and the MCP tools.
import { db } from './db.js';
import { newId } from './auth.js';

export const STATUSES = ['draft', 'sent', 'viewed', 'accepted', 'declined'];

const str = (v, max = 20000) => (v == null ? '' : String(v)).slice(0, max);
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

function cleanSections(sections) {
  if (!Array.isArray(sections)) return [];
  return sections.slice(0, 40).map((s) => ({ heading: str(s?.heading, 200), body: str(s?.body) }))
    .filter((s) => s.heading || s.body);
}
function cleanItems(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 100).map((i) => ({
    description: str(i?.description, 500),
    quantity: Math.max(0, num(i?.quantity, 1)),
    unitPrice: Math.max(0, num(i?.unitPrice ?? i?.unit_price ?? i?.price, 0)),
  })).filter((i) => i.description);
}

// Fields a person or Claude may set. Unknown keys are ignored.
export function applyFields(p, f) {
  if (f.title !== undefined) p.title = str(f.title, 200) || 'Untitled proposal';
  for (const k of ['clientName', 'clientCompany', 'clientEmail', 'preparedBy']) {
    if (f[k] !== undefined) p[k] = str(f[k], 200);
  }
  if (f.summary !== undefined) p.summary = str(f.summary, 5000);
  if (f.terms !== undefined) p.terms = str(f.terms, 10000);
  if (f.currency !== undefined) p.currency = (str(f.currency, 3).toUpperCase() || 'USD');
  if (f.validUntil !== undefined) p.validUntil = /^\d{4}-\d{2}-\d{2}$/.test(f.validUntil || '') ? f.validUntil : '';
  if (f.taxRate !== undefined) p.taxRate = Math.min(100, Math.max(0, num(f.taxRate)));
  if (f.discount !== undefined) p.discount = Math.max(0, num(f.discount));
  if (f.sections !== undefined) p.sections = cleanSections(f.sections);
  if (f.lineItems !== undefined) p.lineItems = cleanItems(f.lineItems);
  return p;
}

export function totals(p) {
  const subtotal = (p.lineItems || []).reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const discount = Math.min(p.discount || 0, subtotal);
  const tax = ((subtotal - discount) * (p.taxRate || 0)) / 100;
  return { subtotal, discount, tax, total: subtotal - discount + tax };
}

export function money(n, currency = 'USD') {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch { return `${currency} ${Number(n).toFixed(2)}`; }
}

function log(p, type, detail = '') {
  (p.activity ||= []).unshift({ type, detail: str(detail, 300), at: new Date().toISOString() });
  p.activity = p.activity.slice(0, 200);
}

export async function createProposal(user, fields, source = 'web') {
  const now = new Date().toISOString();
  const p = applyFields({
    id: newId(10), userId: user.id, title: 'Untitled proposal',
    clientName: '', clientCompany: '', clientEmail: '', preparedBy: user.name + (user.company ? `, ${user.company}` : ''),
    summary: '', sections: [], lineItems: [], currency: 'USD', taxRate: 0, discount: 0,
    validUntil: '', terms: '', status: 'draft', views: 0, createdAt: now, updatedAt: now,
    source, activity: [],
  }, fields);
  log(p, 'created', source === 'claude' ? 'Created from Claude' : 'Created in Pactly');
  await db.put('proposals', p.id, p);
  return p;
}

export async function getOwned(user, id) {
  const p = await db.get('proposals', String(id).trim());
  return p && p.userId === user.id ? p : null;
}

export async function listProposals(user) {
  const all = await db.find('proposals', 'userId', user.id);
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function isLocked(p) { return p.status === 'accepted'; }

export async function updateProposal(p, fields, source = 'web') {
  if (isLocked(p)) throw new Error('This proposal has been accepted and is locked. Duplicate it to make changes.');
  applyFields(p, fields);
  p.updatedAt = new Date().toISOString();
  log(p, 'edited', source === 'claude' ? 'Edited from Claude' : 'Edited in Pactly');
  await db.put('proposals', p.id, p);
  return p;
}

export async function publishProposal(p, source = 'web') {
  if (isLocked(p)) return p;
  if (p.status === 'draft' || p.status === 'declined') p.status = 'sent';
  p.publishedAt ||= new Date().toISOString();
  p.updatedAt = new Date().toISOString();
  log(p, 'published', source === 'claude' ? 'Shared from Claude' : 'Shared link created');
  await db.put('proposals', p.id, p);
  return p;
}

export async function unpublishProposal(p) {
  if (isLocked(p)) return p;
  p.status = 'draft';
  p.updatedAt = new Date().toISOString();
  log(p, 'unpublished', 'Link turned off');
  await db.put('proposals', p.id, p);
  return p;
}

export async function recordView(p, meta = '') {
  p.views = (p.views || 0) + 1;
  const now = new Date().toISOString();
  p.firstViewedAt ||= now;
  p.lastViewedAt = now;
  if (p.status === 'sent') p.status = 'viewed';
  // Log only the first view and then at most one view per hour, to keep the feed readable.
  const lastLogged = (p.activity || []).find((a) => a.type === 'viewed');
  if (!lastLogged || Date.now() - Date.parse(lastLogged.at) > 3600e3) log(p, 'viewed', meta);
  await db.put('proposals', p.id, p);
}

export async function acceptProposal(p, { name, email, note }) {
  p.status = 'accepted';
  p.acceptance = { name: str(name, 200), email: str(email, 200), note: str(note, 2000), at: new Date().toISOString(), total: totals(p).total };
  p.updatedAt = p.acceptance.at;
  log(p, 'accepted', `Accepted by ${p.acceptance.name}`);
  await db.put('proposals', p.id, p);
}

export async function declineProposal(p, { name, reason }) {
  p.status = 'declined';
  p.decline = { name: str(name, 200), reason: str(reason, 2000), at: new Date().toISOString() };
  p.updatedAt = p.decline.at;
  log(p, 'declined', `Declined${p.decline.name ? ' by ' + p.decline.name : ''}`);
  await db.put('proposals', p.id, p);
}

export async function duplicateProposal(user, p) {
  const copy = await createProposal(user, { ...p, title: p.title + ' (copy)' }, 'web');
  return copy;
}

export async function deleteProposal(p) { await db.del('proposals', p.id); }

// Compact view used by MCP responses.
export function summarize(p, baseUrl) {
  const t = totals(p);
  return {
    id: p.id, title: p.title, client: [p.clientName, p.clientCompany].filter(Boolean).join(', '),
    status: p.status, total: money(t.total, p.currency), views: p.views || 0,
    lastViewedAt: p.lastViewedAt || null,
    acceptedBy: p.acceptance?.name || null, acceptedAt: p.acceptance?.at || null,
    declineReason: p.decline?.reason || null,
    editUrl: `${baseUrl}/proposals/${p.id}`,
    clientUrl: p.status === 'draft' ? null : `${baseUrl}/p/${p.id}`,
    updatedAt: p.updatedAt,
  };
}
