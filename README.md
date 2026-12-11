# Pactly

**Client proposals your own Claude writes, and your clients sign.**

A freelancer pastes call notes into Claude: *"Write a proposal for Priya at Brightside Dental: new site, booking widget, 5 weeks, about $8k."* Claude writes the proposal and saves it to Pactly through MCP. The freelancer edits it in Pactly and shares one link. The client opens it on any device and clicks **Accept**. Pactly tracks every view.

**No AI inside.** Pactly has no OpenAI, Anthropic or other AI keys. The customer's own Claude plan does all the writing. Pactly stores, edits, hosts and tracks.

---

## Links to submit

| What | Value |
|---|---|
| Live app | `https://<your-service>.onrender.com` |
| Test login | `demo@pactly.app` / `pactly-demo` |
| MCP link (demo account) | `https://<your-service>.onrender.com/mcp/pk_demo_pactly_2026` (also shown under **Connect Claude**) |

## Connect it to Claude (about 1 minute)

1. Sign in to Pactly (or create an account) and open **Connect Claude**. Copy your private connector URL.
2. In **claude.ai**, go to **Settings → Connectors → Add custom connector**.
   Name: `Pactly`. URL: paste the URL. Leave the OAuth fields empty. Click **Add**.
3. In a new chat, check that **Pactly** is switched on in the tools menu.
4. Ask: *"Write a proposal for Priya at Brightside Dental from my notes: new website, booking widget, 5 weeks, budget around $8k. Save it to Pactly."*
5. Open the link Claude gives you (or the Pactly dashboard, which refreshes itself). Edit, then click **Share with client**.

Claude Code: `claude mcp add --transport http pactly https://<your-service>.onrender.com/mcp/pk_…`

### MCP tools

| Tool | What it does |
|---|---|
| `create_proposal` | Saves a new draft: title, client, summary, sections (markdown), line items, currency, discount, tax, expiry, terms |
| `list_proposals` | Every proposal with status, total, views and links (optional status filter) |
| `get_proposal` | Full content, totals, views, acceptance or decline reason, activity log |
| `update_proposal` | Changes any fields. Accepted proposals are locked |
| `share_proposal` | Turns on the client link and returns it |

## Deploy to Render (about 10 minutes)

1. Push this folder to a new GitHub repo:
   ```bash
   cd pactly
   git init && git add . && git commit -m "Pactly v1"
   git branch -M main
   git remote add origin https://github.com/<you>/pactly.git
   git push -u origin main
   ```
2. On [render.com](https://render.com): **New → Blueprint**, pick the repo, and click **Apply**. `render.yaml` creates the web service, a free Postgres database and a random `SESSION_SECRET`.
3. Wait for the first deploy to finish (a few minutes), then open `https://<your-service>.onrender.com`. The demo account and a sample proposal are created on first start.
4. `render.yaml` sets `DEMO_API_KEY=pk_demo_pactly_2026`, so the demo account's connector URL is fixed and survives a database rebuild. The demo account cannot regenerate it, so one reviewer can't break the link for the others. Change the value if you want a different link.

Notes:
- Free Render services sleep after about 15 minutes idle; the first request then takes 30–60 seconds. Open the app once before recording or sending the link. The $7/month Starter plan avoids this.
- Render's free Postgres expires after 30 days. That's fine for the assignment; for real use, upgrade it or point `DATABASE_URL` at Neon or Supabase.

## Run locally

```bash
npm install
npm start               # http://localhost:3000, saves to data/db.json
npm test                # in a second terminal: full end-to-end test via a real MCP client
```

Environment variables: `DATABASE_URL` (Postgres; without it, a JSON file is used), `SESSION_SECRET`, `PUBLIC_URL` (optional; overrides the auto-detected base URL), `DEMO_API_KEY` (optional), `PORT`.

## How it is built

- **Node 20+, Express 5**, server-rendered HTML with a small vanilla-JS editor. No front-end build step.
- **MCP**: official `@modelcontextprotocol/sdk`, Streamable HTTP, stateless, at `/mcp/:key`. Each user gets a secret key in their URL and can regenerate it.
- **Storage**: Postgres (one JSONB table) in production, JSON file locally.
- **Client page** `/p/:id`: tracks views (skips the owner and link-preview bots), records acceptance with the typed name, email, time and agreed total, and locks the proposal after acceptance. Drafts are never public.
- **Safety**: markdown is rendered by a small escaper with no HTML passthrough, passwords are hashed with scrypt, sessions use HMAC-signed `SameSite=Lax` cookies.

```
server.js          routes: auth, dashboard, editor API, public page
src/mcp.js         MCP server and tools
src/proposals.js   proposal model, totals, status changes
src/views.js       HTML pages
src/db.js          Postgres / JSON-file storage
public/            CSS and editor script
test/e2e.mjs       end-to-end test (Claude → app → client accepts)
```
