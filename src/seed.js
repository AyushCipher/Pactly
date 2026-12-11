// Creates the demo account (and one example proposal) the first time the app starts.
import { userByEmail, createUser } from './auth.js';
import { createProposal, publishProposal } from './proposals.js';
import { db } from './db.js';

export const DEMO = { email: 'demo@pactly.app', password: 'pactly-demo' };

export const isDemo = (user) => user?.email === DEMO.email;

export async function seed() {
  const existing = await userByEmail(DEMO.email);
  if (existing) {
    // Keep the demo connector URL stable: it is the MCP link handed to reviewers.
    const key = process.env.DEMO_API_KEY;
    if (key && key.startsWith('pk_') && existing.apiKey !== key) {
      existing.apiKey = key;
      await db.put('users', existing.id, existing);
    }
    return;
  }
  const user = await createUser({
    ...DEMO, name: 'Aarav Mehta', company: 'Northlight Studio',
    apiKey: process.env.DEMO_API_KEY || undefined,
  });
  const p = await createProposal(user, {
    title: 'Brand refresh and website for Kettle & Co.',
    clientName: 'Sara Kim', clientCompany: 'Kettle & Co.', clientEmail: 'sara@kettle.example',
    summary: 'A modern brand identity and a fast, mobile-first website that turns weekend browsers into wholesale enquiries, live in six weeks.',
    sections: [
      { heading: 'What we heard', body: 'Kettle & Co. has outgrown its 2019 look. Wholesale buyers find the site hard to use on phones, and enquiries arrive by Instagram DM, where they get lost.\n\nYou want:\n- A brand that feels premium enough for hotel and café buyers\n- A site the team can update without a developer\n- One clear way for wholesale buyers to get in touch' },
      { heading: 'Scope of work', body: '1. **Brand refresh**: logo refinement, colour palette, type system, packaging label template\n2. **Website**: 8 pages on Webflow, product catalogue, wholesale enquiry form\n3. **Handover**: 60-minute training session and a short editing guide' },
      { heading: 'Timeline', body: '- **Weeks 1–2**: brand workshop and identity directions\n- **Weeks 3–5**: website design and build\n- **Week 6**: content load, testing and launch' },
      { heading: 'Why Northlight', body: 'We have launched 40+ sites for independent food and drink brands. Our last three clients saw wholesale enquiries rise by an average of **2.3×** within 90 days.' },
    ],
    lineItems: [
      { description: 'Brand refresh (identity + label template)', quantity: 1, unitPrice: 4200 },
      { description: 'Website design & build (8 pages)', quantity: 1, unitPrice: 6800 },
      { description: 'Training & handover', quantity: 1, unitPrice: 500 },
    ],
    currency: 'USD', discount: 500, validUntil: '2027-03-31',
    terms: '- 50% on acceptance, 50% at launch\n- Two rounds of revisions per phase\n- Hosting and domain billed directly to Kettle & Co.',
  }, 'web');
  await publishProposal(p);
  console.log('Seeded demo account', DEMO.email);
}
