// MCP server: the "plug" between the customer's own Claude and Pactly.
// No AI runs here: Claude does the writing, these tools only save and serve it.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { userByApiKey } from './auth.js';
import {
  createProposal, getOwned, listProposals, updateProposal, publishProposal, summarize, totals, money,
} from './proposals.js';

const section = z.object({
  heading: z.string().describe('Section heading, e.g. "Scope of work"'),
  body: z.string().describe('Section content in markdown: paragraphs, **bold**, "- " bullets, "1. " numbered lists'),
});
const lineItem = z.object({
  description: z.string().describe('What the client is paying for'),
  quantity: z.number().min(0).default(1),
  unitPrice: z.number().min(0).describe('Price per unit, in the proposal currency, without symbols'),
});

const fields = {
  title: z.string().describe('Proposal title, outcome-focused, e.g. "New booking website for Brightside Dental"'),
  clientName: z.string().optional().describe('Name of the person receiving the proposal'),
  clientCompany: z.string().optional(),
  clientEmail: z.string().optional(),
  preparedBy: z.string().optional().describe('Sender shown on the proposal. Defaults to the account name'),
  summary: z.string().optional().describe('1–2 sentence executive summary shown under the title'),
  sections: z.array(section).optional().describe(
    'Body of the proposal, in order. A strong proposal usually has: Understanding of your goals, Scope of work, Deliverables, Timeline, Why us. Pricing is NOT a section: use lineItems.'),
  lineItems: z.array(lineItem).optional().describe('Priced items. Totals are calculated by Pactly'),
  currency: z.string().length(3).optional().describe('ISO currency code, e.g. USD, INR, EUR. Default USD'),
  discount: z.number().min(0).optional().describe('Flat discount amount'),
  taxRate: z.number().min(0).max(100).optional().describe('Tax percent, e.g. 18 for GST'),
  validUntil: z.string().optional().describe('Expiry date, YYYY-MM-DD'),
  terms: z.string().optional().describe('Payment terms and conditions in markdown, e.g. 50% upfront, 50% on delivery'),
};

const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }], structuredContent: obj });
const fail = (msg) => ({ content: [{ type: 'text', text: msg }], isError: true });

function buildServer(user, baseUrl) {
  const server = new McpServer(
    { name: 'pactly', version: '1.0.0' },
    {
      instructions:
        'Pactly hosts client proposals that clients can open and accept online. ' +
        'When the user wants a proposal, quote or statement of work, write it yourself from their notes, then save it with create_proposal. ' +
        'Put prices in lineItems (never as a section). After saving, give the user the editUrl so they can review it in Pactly. ' +
        'Only call share_proposal when the user says it is ready to send. Use list_proposals / get_proposal to report which clients viewed or accepted.',
    },
  );

  server.registerTool('create_proposal', {
    title: 'Create proposal',
    description: 'Save a new client proposal in Pactly as a draft. Write the full content (summary, sections, line items, terms) before calling. Returns the link where the user can review and edit it.',
    inputSchema: fields,
  }, async (args) => {
    const p = await createProposal(user, args, 'claude');
    return ok({ message: 'Proposal saved as a draft in Pactly. Share the editUrl with the user so they can review it.', ...summarize(p, baseUrl) });
  });

  server.registerTool('list_proposals', {
    title: 'List proposals',
    description: 'List all proposals in the workspace with status (draft, sent, viewed, accepted, declined), total value, view counts and links.',
    inputSchema: { status: z.enum(['draft', 'sent', 'viewed', 'accepted', 'declined']).optional().describe('Only return this status') },
    annotations: { readOnlyHint: true },
  }, async ({ status }) => {
    let all = await listProposals(user);
    if (status) all = all.filter((p) => p.status === status);
    return ok({ count: all.length, proposals: all.map((p) => summarize(p, baseUrl)) });
  });

  server.registerTool('get_proposal', {
    title: 'Get proposal',
    description: 'Read one proposal in full, including its content, pricing totals, client views, acceptance or decline reason, and activity history. Use before revising a proposal.',
    inputSchema: { id: z.string().describe('Proposal id from create_proposal or list_proposals') },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => {
    const p = await getOwned(user, id);
    if (!p) return fail(`No proposal with id "${id}". Call list_proposals to find it.`);
    const t = totals(p);
    const { userId, activity, ...content } = p;
    return ok({
      ...summarize(p, baseUrl), content,
      totals: { subtotal: money(t.subtotal, p.currency), discount: money(t.discount, p.currency), tax: money(t.tax, p.currency), total: money(t.total, p.currency) },
      activity: (activity || []).slice(0, 20),
    });
  });

  server.registerTool('update_proposal', {
    title: 'Update proposal',
    description: 'Change an existing proposal. Only send the fields you want to change. sections and lineItems REPLACE the whole list, so call get_proposal first and send the full updated list. Accepted proposals are locked.',
    inputSchema: { id: z.string(), ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])) },
  }, async ({ id, ...changes }) => {
    const p = await getOwned(user, id);
    if (!p) return fail(`No proposal with id "${id}".`);
    try {
      await updateProposal(p, changes, 'claude');
      return ok({ message: 'Proposal updated.', ...summarize(p, baseUrl) });
    } catch (e) { return fail(e.message); }
  });

  server.registerTool('share_proposal', {
    title: 'Share proposal with client',
    description: 'Turn on the client link for a proposal so the client can open and accept it. Only do this when the user confirms it is ready to send. Returns the clientUrl to send to the client.',
    inputSchema: { id: z.string() },
  }, async ({ id }) => {
    const p = await getOwned(user, id);
    if (!p) return fail(`No proposal with id "${id}".`);
    await publishProposal(p, 'claude');
    return ok({ message: 'Client link is live. Send the clientUrl to the client; Pactly tracks views and acceptance.', ...summarize(p, baseUrl) });
  });

  return server;
}

export function mountMcp(app, baseUrlOf) {
  const handler = async (req, res) => {
    const user = await userByApiKey(req.params.key);
    if (!user) return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Invalid Pactly connector URL. Copy it again from Pactly → Connect Claude.' }, id: null });
    if (req.method !== 'POST') {
      // Stateless server: no standalone SSE stream or sessions to delete.
      return res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
    }
    const server = buildServer(user, baseUrlOf(req));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error('MCP error', e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
  };
  app.all('/mcp/:key', handler);
}
