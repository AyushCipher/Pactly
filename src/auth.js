import crypto from 'node:crypto';
import { db } from './db.js';

const SECRET = process.env.SESSION_SECRET || 'dev-secret-change-me';
const COOKIE = 'pactly_session';
const MAX_AGE_DAYS = 30;

export const newId = (n = 10) => {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(n);
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
};
export const newApiKey = () => 'pk_' + crypto.randomBytes(18).toString('base64url');

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}
export function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 32);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');

export function setSession(res, userId) {
  const exp = Date.now() + MAX_AGE_DAYS * 864e5;
  const v = `${userId}.${exp}`;
  res.cookie(COOKIE, `${v}.${sign(v)}`, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_DAYS * 864e5, path: '/',
  });
}
export function clearSession(res) { res.clearCookie(COOKIE, { path: '/' }); }

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((p) => p.trim().split('=')).filter((p) => p[0])
    .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

// Attaches req.user if a valid session cookie is present.
export async function loadUser(req, _res, next) {
  try {
    const raw = parseCookies(req.headers.cookie)[COOKIE];
    if (raw) {
      const [id, exp, sig] = raw.split('.');
      const v = `${id}.${exp}`;
      if (sig && sig.length === sign(v).length &&
          crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(v))) && Number(exp) > Date.now()) {
        req.user = await db.get('users', id);
      }
    }
  } catch { /* ignore bad cookies */ }
  next();
}

export function requireUser(req, res, next) {
  if (req.user) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
}

export async function userByEmail(email) {
  const r = await db.find('users', 'email', String(email).trim().toLowerCase());
  return r[0] || null;
}
export async function userByApiKey(key) {
  if (!key || !key.startsWith('pk_')) return null;
  const r = await db.find('users', 'apiKey', key);
  return r[0] || null;
}

export async function createUser({ email, password, name, company, apiKey }) {
  const user = {
    id: newId(12),
    email: String(email).trim().toLowerCase(),
    name: String(name || '').trim() || email.split('@')[0],
    company: String(company || '').trim(),
    passHash: hashPassword(password),
    apiKey: apiKey || newApiKey(),
    createdAt: new Date().toISOString(),
  };
  await db.put('users', user.id, user);
  return user;
}
