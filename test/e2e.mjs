// End-to-end check: acts as Claude (through a real MCP client) and as the client in a browser.
// Usage: BASE=http://localhost:3000 node test/e2e.mjs
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://localhost:3000';
const email = `t${Date.now()}@example.com`;
const UA = { 'User-Agent': 'Mozilla/5.0 (iPhone; Mobile)' };

// 1. Sign up and read the connector URL from the Connect page
let r = await fetch(`${BASE}/signup`, { method: 'POST', redirect: 'manual',
  body: new URLSearchParams({ email, password: 'secret12', name: 'Test Founder', company: 'Test Co' }) });
assert.equal(r.status, 302);
const cookie = r.headers.get('set-cookie').split(';')[0];
const html = await (await fetch(`${BASE}/connect`, { headers: { cookie } })).text();
const mcpUrl = html.match(/id="mcpurl"[^>]*|value="([^"]*\/mcp\/pk_[^"]+)"/g).join(' ').match(/https?:\/\/[^"\s]+\/mcp\/pk_[\w-]+/)[0];
console.log('✓ signed up, connector URL', mcpUrl);

// 2. Connect as Claude would
const client = new Client({ name: 'e2e', version: '1' });
await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl)));
const { tools } = await client.listTools();
console.log('✓ tools:', tools.map((t) => t.name).join(', '));
const call = async (name, args) => {
  const res = await client.callTool({ name, arguments: args });
  if (res.isError) throw new Error(res.content[0].text);
  return JSON.parse(res.content[0].text);
};

// 3. Claude writes and saves a proposal
const created = await call('create_proposal', {
  title: 'Booking website for Brightside Dental', clientName: 'Priya Shah', clientCompany: 'Brightside Dental',
  summary: 'A fast site with online booking.',
  sections: [{ heading: 'Scope', body: '- 5 pages\n- Booking widget\n\n**Live in 5 weeks.**' }],
  lineItems: [{ description: 'Design & build', quantity: 1, unitPrice: 6500 }, { description: 'Booking setup', quantity: 1, unitPrice: 1500 }],
  currency: 'USD', taxRate: 10, terms: '50% upfront',
});
assert.equal(created.status, 'draft'); assert.equal(created.total, '$8,800.00');
console.log('✓ create_proposal', created.id, created.total);

// Draft must not be public
assert.equal((await fetch(`${BASE}/p/${created.id}`, { headers: UA })).status, 404);

// 4. The person edits it in the app (same API the editor uses)
r = await fetch(`${BASE}/api/proposals/${created.id}`, { method: 'PUT', headers: { cookie, 'Content-Type': 'application/json' },
  body: JSON.stringify({ title: 'Booking website for Brightside Dental (v2)', discount: 300 }) });
assert.equal(r.status, 200);
console.log('✓ edited in app');

// 5. Claude reads it back, revises, and shares
const got = await call('get_proposal', { id: created.id });
assert.match(got.title, /v2/);
await call('update_proposal', { id: created.id, validUntil: '2099-01-31' });
const shared = await call('share_proposal', { id: created.id });
assert.ok(shared.clientUrl);
console.log('✓ shared', shared.clientUrl);

// 6. Client opens and accepts
const page = await (await fetch(shared.clientUrl, { headers: UA })).text();
assert.match(page, /Accept proposal/); assert.match(page, /<li>5 pages<\/li>/);
r = await fetch(`${shared.clientUrl}/accept`, { method: 'POST', redirect: 'manual', headers: UA,
  body: new URLSearchParams({ name: 'Priya Shah', email: 'priya@example.com' }) });
assert.equal(r.status, 302);
const after = await call('get_proposal', { id: created.id });
assert.equal(after.status, 'accepted'); assert.equal(after.views, 1); assert.equal(after.acceptedBy, 'Priya Shah');
console.log('✓ accepted by client; views =', after.views, 'total =', after.totals.total);

// 7. Locked after acceptance; bad keys rejected
await assert.rejects(call('update_proposal', { id: created.id, title: 'x' }), /locked/);
r = await fetch(`${BASE}/mcp/pk_wrong`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: '{}' });
assert.equal(r.status, 401);
const list = await call('list_proposals', {});
assert.equal(list.count, 1);
console.log('✓ lock + auth checks pass');
await client.close();
console.log('\nAll end-to-end checks passed.');
