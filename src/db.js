// Tiny document store. Uses Postgres when DATABASE_URL is set (production),
// otherwise a JSON file on disk (local development). Every record is a JSON
// document in a collection, which keeps both backends identical.
import fs from 'node:fs';
import path from 'node:path';

let backend;

class FileBackend {
  constructor(file) {
    this.file = file;
    this.data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  }
  async init() {}
  col(c) { return (this.data[c] ||= {}); }
  flush() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  async get(c, id) { const d = this.col(c)[id]; return d ? structuredClone(d) : null; }
  async put(c, id, doc) { this.col(c)[id] = structuredClone(doc); this.flush(); return doc; }
  async del(c, id) { delete this.col(c)[id]; this.flush(); }
  async find(c, field, value) {
    return Object.values(this.col(c)).filter((d) => d[field] === value).map((d) => structuredClone(d));
  }
}

class PgBackend {
  constructor(url) { this.url = url; }
  async init() {
    const { default: pg } = await import('pg');
    const ssl = /localhost|127\.0\.0\.1/.test(this.url) ? false : { rejectUnauthorized: false };
    this.pool = new pg.Pool({ connectionString: this.url, ssl, max: 5 });
    await this.pool.query(`CREATE TABLE IF NOT EXISTS docs (
      col TEXT NOT NULL, id TEXT NOT NULL, data JSONB NOT NULL,
      PRIMARY KEY (col, id))`);
  }
  async get(c, id) {
    const r = await this.pool.query('SELECT data FROM docs WHERE col=$1 AND id=$2', [c, id]);
    return r.rows[0]?.data ?? null;
  }
  async put(c, id, doc) {
    await this.pool.query(
      `INSERT INTO docs (col, id, data) VALUES ($1,$2,$3)
       ON CONFLICT (col, id) DO UPDATE SET data = EXCLUDED.data`, [c, id, doc]);
    return doc;
  }
  async del(c, id) { await this.pool.query('DELETE FROM docs WHERE col=$1 AND id=$2', [c, id]); }
  async find(c, field, value) {
    const r = await this.pool.query('SELECT data FROM docs WHERE col=$1 AND data->>$2 = $3', [c, field, String(value)]);
    return r.rows.map((x) => x.data);
  }
}

export async function initDb() {
  if (!process.env.DATABASE_URL && process.env.VERCEL) {
    throw new Error('DATABASE_URL is not set. Vercel has no writable disk: add a Postgres connection string (e.g. Neon) in Project Settings → Environment Variables.');
  }
  backend = process.env.DATABASE_URL
    ? new PgBackend(process.env.DATABASE_URL)
    : new FileBackend(process.env.DATA_FILE || path.resolve('data/db.json'));
  await backend.init();
  console.log(`Storage: ${process.env.DATABASE_URL ? 'Postgres' : 'JSON file'}`);
}

export const db = {
  get: (c, id) => backend.get(c, id),
  put: (c, id, doc) => backend.put(c, id, doc),
  del: (c, id) => backend.del(c, id),
  find: (c, f, v) => backend.find(c, f, v),
};
