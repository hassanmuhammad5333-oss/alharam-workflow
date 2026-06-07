# Al Haram Papers — Deployment Guide
## From zero to live in ~45 minutes

---

## What you need (all free or cheap)
| Service | Cost | Purpose |
|---|---|---|
| Railway.app | ~$5/month | Backend (Node.js) + PostgreSQL |
| Vercel | Free | Dashboard (React) |
| WATI | ~$40/month | WhatsApp Business API |
| GitHub | Free | Code hosting |

---

## STEP 1 — Push code to GitHub

1. Go to github.com → New repository → name it `alharam-system` → Create
2. On your computer, open a terminal and run:

```bash
# First time setup
git init alharam-system
cd alharam-system

# Copy your backend files into alharam-system/backend/
# Copy your dashboard files into alharam-system/dashboard/

git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/alharam-system.git
git push -u origin main
```

---

## STEP 2 — Deploy the database on Railway

1. Go to **railway.app** → Sign up with GitHub
2. Click **New Project** → **Deploy PostgreSQL**
3. Once created, click on the Postgres service → **Variables** tab
4. Copy the `DATABASE_URL` — looks like:
   `postgresql://postgres:xxxx@containers-xx.railway.app:xxxx/railway`

5. Open **railway.app** → your project → **New Service** → **GitHub Repo**
6. Select `alharam-system`, set **Root directory** = `backend`
7. Add these environment variables:

```
DATABASE_URL        = (paste from step 4)
PORT                = 4000
NODE_ENV            = production
WATI_API_URL        = https://live-server-XXXXX.wati.io
WATI_API_TOKEN      = (from WATI dashboard)
OWNER_WHATSAPP      = 923XXXXXXXXX
ANTHROPIC_API_KEY   = sk-ant-...
QUOTE_AUTO_SEND_DELAY_MS = 120000
```

8. Set **Start command** = `node server.js`
9. Deploy. Railway gives you a URL like `https://alharam-backend.up.railway.app`

---

## STEP 3 — Run the database schema

1. In Railway, click your PostgreSQL service → **Query** tab
2. Paste the entire contents of `schema.sql` and run it
3. You should see tables created + seed customers inserted

---

## STEP 4 — Deploy the dashboard on Vercel

1. Go to **vercel.com** → Sign up with GitHub
2. Click **Add New Project** → Import `alharam-system`
3. Set **Root directory** = `dashboard`
4. Add environment variable:
   ```
   VITE_API_URL = https://alharam-backend.up.railway.app/api
   ```
5. Click **Deploy**
6. Vercel gives you a URL like `https://alharam-dashboard.vercel.app`

---

## STEP 5 — Connect WATI webhook

1. Log into **app.wati.io**
2. Go to **Settings** → **Webhooks** → **Add Webhook**
3. Set URL = `https://alharam-backend.up.railway.app/api/webhook/wati`
4. Set events = **Message Received**
5. Save

From this point, every WhatsApp message to your business number triggers your backend.

---

## STEP 6 — Test the full flow

Send this WhatsApp message to your business number:
```
bleach card required
25x32-210 gsm 425 pkts
```

You should see:
1. AI replies asking about grain issue
2. You answer all 4 questions
3. Engine calculates
4. You get a WhatsApp notification on your phone with the quote preview
5. 2 minutes later it auto-sends to the customer (or you override on the dashboard)

---

## Daily workflow

**Morning (2 minutes):**
1. Open Busy → run stock report → screenshot it
2. Open dashboard → Upload Stock → AI parses it → confirm → saved

**During the day:**
- Customers WhatsApp your number
- AI handles everything
- Your phone gets notified for each quote
- Override or let it auto-send
- Resolve any balance reel decisions from the Decisions page

---

## Updating the backend code

```bash
git add .
git commit -m "your change"
git push
```
Railway auto-deploys on every push. No manual steps needed.

---

## If something breaks

- **Backend logs**: Railway dashboard → your service → Logs tab
- **Webhook not firing**: Check WATI webhook settings, make sure URL is correct
- **DB error**: Check DATABASE_URL environment variable is correct
- **Quote not sending**: Check WATI_API_TOKEN and WATI_API_URL

---

## Architecture diagram

```
Customer WhatsApp
      ↓  ↑
   WATI API
      ↓  ↑ (webhook POST)
Railway Backend (Node.js :4000)
   ├── Webhook handler → Conversation FSM
   ├── Fulfillment Engine (calculations, slitting logic)
   ├── Quote Timer (2-min auto-send)
   └── PostgreSQL (Railway)
           ↑ (REST API)
Vercel Dashboard (React)
      ↑
   You (owner)
```
