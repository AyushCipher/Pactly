import express from 'express';
import { initDb, db } from './src/db.js';
import {
  loadUser, requireUser, setSession, clearSession, checkPassword, createUser, userByEmail, newApiKey,
} from './src/auth.js';
import {
  createProposal, getOwned, listProposals, updateProposal, publishProposal, unpublishProposal,
  recordView, acceptProposal, declineProposal, duplicateProposal, deleteProposal,
} from './src/proposals.js';
import * as V from './src/views.js';
import { mountMcp } from './src/mcp.js';
import { seed, isDemo } from './src/seed.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

const baseUrlOf = (req) => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

// Storage is set up once per process. On Vercel each cold start runs this on the first request.
let ready;
app.use(async (_req, _res, next) => {
  try { await (ready ||= initDb().then(seed)); next(); }
  catch (e) { ready = undefined; next(e); }
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
// Served at the site root, which matches how Vercel serves the public/ folder.
app.use(express.static('public', { maxAge: '1h', index: false }));

// MCP endpoint (authenticated by the secret key in the URL, not by cookie).
mountMcp(app, baseUrlOf);

app.use(loadUser);
const page = (res, html, status = 200) => res.status(status).type('html').send(html);
const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/dashboard');

app.get('/health', (_req, res) => res.json({ ok: true }));

// ---------- marketing + auth ----------
app.get('/', (req, res) => (req.user ? res.redirect('/dashboard') : page(res, V.landingPage())));
app.get('/login', (req, res) => page(res, V.authPage({ mode: 'login', next: req.query.next, demo: req.query.demo === '1' })));
app.get('/signup', (_req, res) => page(res, V.authPage({ mode: 'signup' })));

app.post('/login', async (req, res) => {
  const { email = '', password = '', next } = req.body;
  const user = await userByEmail(email);
  if (!user || !checkPassword(password, user.passHash)) {
    return page(res, V.authPage({ mode: 'login', error: 'Wrong email or password.', next }), 401);
  }
  setSession(res, user.id);
  res.redirect(safeNext(next));
});

app.post('/signup', async (req, res) => {
  const { email = '', password = '', name, company } = req.body;
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 6) {
    return page(res, V.authPage({ mode: 'signup', error: 'Enter a valid email and a password of at least 6 characters.' }), 400);
  }
  if (await userByEmail(email)) return page(res, V.authPage({ mode: 'signup', error: 'That email already has an account. Sign in instead.' }), 400);
  const user = await createUser({ email, password, name, company });
  setSession(res, user.id);
  res.redirect('/connect');
});

app.post('/logout', (_req, res) => { clearSession(res); res.redirect('/'); });

// ---------- app (signed in) ----------
async function stampFor(user) {
  const all = await listProposals(user);
  const views = all.reduce((n, p) => n + (p.views || 0), 0);
  return `${all.length}:${all[0]?.updatedAt || ''}:${views}`;
}

app.get('/dashboard', requireUser, async (req, res) => {
  const proposals = await listProposals(req.user);
  page(res, V.dashboardPage({ user: req.user, proposals, stamp: await stampFor(req.user) }));
});
app.get('/api/stamp', requireUser, async (req, res) => res.json({ stamp: await stampFor(req.user) }));

app.get('/connect', requireUser, (req, res) => page(res, V.connectPage({ user: req.user, baseUrl: baseUrlOf(req), demo: isDemo(req.user) })));
app.post('/connect/rotate', requireUser, async (req, res) => {
  // The shared demo account's URL is the published MCP link; one visitor must not break it for everyone.
  if (isDemo(req.user)) return res.redirect('/connect');
  req.user.apiKey = newApiKey();
  await db.put('users', req.user.id, req.user);
  res.redirect('/connect');
});

app.post('/proposals/new', requireUser, async (req, res) => {
  const p = await createProposal(req.user, {
    title: 'New proposal',
    sections: [{ heading: 'Scope of work', body: '' }],
    lineItems: [{ description: 'Project fee', quantity: 1, unitPrice: 0 }],
  });
  res.redirect(`/proposals/${p.id}`);
});

app.get('/proposals/:id', requireUser, async (req, res) => {
  const p = await getOwned(req.user, req.params.id);
  if (!p) return page(res, V.notFoundPage(req.user), 404);
  page(res, V.editorPage({ user: req.user, p, baseUrl: baseUrlOf(req) }));
});

app.post('/proposals/:id/duplicate', requireUser, async (req, res) => {
  const p = await getOwned(req.user, req.params.id);
  if (!p) return page(res, V.notFoundPage(req.user), 404);
  const copy = await duplicateProposal(req.user, p);
  res.redirect(`/proposals/${copy.id}`);
});

// JSON API used by the editor
const owned = async (req, res, next) => {
  const p = await getOwned(req.user, req.params.id);
  if (!p) return res.status(404).json({ error: 'Not found' });
  req.proposal = p; next();
};
app.put('/api/proposals/:id', requireUser, owned, async (req, res) => {
  try { res.json(await updateProposal(req.proposal, req.body || {})); }
  catch (e) { res.status(409).json({ error: e.message }); }
});
app.post('/api/proposals/:id/publish', requireUser, owned, async (req, res) => res.json(await publishProposal(req.proposal)));
app.post('/api/proposals/:id/unpublish', requireUser, owned, async (req, res) => res.json(await unpublishProposal(req.proposal)));
app.delete('/api/proposals/:id', requireUser, owned, async (req, res) => { await deleteProposal(req.proposal); res.json({ ok: true }); });

// ---------- public, client-facing ----------
const BOT = /bot|crawl|spider|preview|slack|whatsapp|facebookexternalhit|linkedin|telegram|discord|curl/i;

app.get('/p/:id', async (req, res) => {
  const p = await db.get('proposals', req.params.id);
  const isOwner = !!(p && req.user && req.user.id === p.userId);
  if (!p || (p.status === 'draft' && !isOwner)) return page(res, V.notFoundPage(), 404);
  const ua = req.get('user-agent') || '';
  if (!isOwner && !BOT.test(ua)) {
    await recordView(p, /mobile/i.test(ua) ? 'Opened on mobile' : 'Opened on desktop');
  }
  const owner = await db.get('users', p.userId);
  res.set('X-Robots-Tag', 'noindex');
  page(res, V.publicPage({ p, owner, isOwner, justActed: req.query.done || '' }));
});

const clientAction = (fn, done) => async (req, res) => {
  const p = await db.get('proposals', req.params.id);
  if (!p || !['sent', 'viewed'].includes(p.status) || (req.user && req.user.id === p.userId)) return res.redirect(`/p/${req.params.id}`);
  if (p.validUntil && new Date(p.validUntil + 'T23:59:59') < new Date()) return res.redirect(`/p/${p.id}`);
  if (done === 'accepted' && !String(req.body.name || '').trim()) return res.redirect(`/p/${p.id}#decision`);
  await fn(p, req.body);
  res.redirect(`/p/${p.id}?done=${done}#decision`);
};
app.post('/p/:id/accept', clientAction(acceptProposal, 'accepted'));
app.post('/p/:id/decline', clientAction(declineProposal, 'declined'));

app.use((req, res) => page(res, V.notFoundPage(req.user), 404));
app.use((err, _req, res, _next) => { console.error(err); res.status(500).type('text').send('Something went wrong.'); });

// Vercel imports the app and runs it as a function; everywhere else it is a normal server.
if (!process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  await (ready ||= initDb().then(seed));
  app.listen(port, () => console.log(`Pactly running on http://localhost:${port}`));
}

export default app;
