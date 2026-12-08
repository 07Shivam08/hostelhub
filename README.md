# HostelHub

Hostel management for students, wardens and hostel managers: room booking and allocation, rent and mess payments, maintenance complaints, visitor logs and leave requests, with AI where it saves real work.

React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Zustand, React Hook Form + Zod, Radix UI, cmdk, Recharts and sonner in the browser. A Hono API server on Node with Postgres (Supabase) and Supabase Auth behind it. AI through Groq (free tier), with Google Gemini as a second option.

The research and full build plan are in [`docs/hostelhub-plan.html`](docs/hostelhub-plan.html).

## Run it

```bash
npm install
cp .env.example .env     # fill in Supabase keys, DATABASE_URL and a Groq key
npm run dev
```

Open http://localhost:5173. `npm run dev` starts the web app (port 5173) and the API server (port 8787). On first start the server creates its tables in a `hostelhub` schema. It never reads or changes anything outside that schema.

### First use

1. **Create an account**, then choose **Set up a hostel**. Add your blocks (floors, rooms per floor, room type, rent) and the rooms and beds are created for you.
2. In **People**, invite wardens (a one-time code or link, valid 7 days) and add maintenance staff.
3. Share the 8-character **student join code** or link (`/join/CODE`) on the notice board or WhatsApp group. Students create an account, enter the code, fill in their profile and living habits, and can book a bed straight away.
4. With Razorpay keys in `.env`, students pay bills online. In test mode (`rzp_test_` keys) no real money moves: in the payment window choose UPI and enter `success@razorpay`. Optionally add your own **UPI ID** in Rules and settings for direct UPI payments confirmed by UTR.

## What's different from a basic hostel app

| Everyone else | HostelHub |
|---|---|
| A list of "available rooms" | A live floor map where you pick a specific bed, held for you for 10 minutes so nobody else can grab it while you decide |
| Random roommates | A compatibility score with the people already in the room (sleep time, tidiness, study style, guests, diet), shown before you book, without revealing names |
| "Sold out" | A waitlist that offers a freed bed to the next matching student automatically, with 48 hours to accept and medical needs first |
| Room change = form + wait | A swap market that finds 2-way and 3-way swaps where everyone gets what they asked for |
| Price = rent | True monthly cost: rent + mess − the rebate you'll likely earn from your own leave history |
| Leave on paper | Parent approves from a one-tap link the warden sends on WhatsApp or SMS (no app, no login), warden approves, a gate pass with a code that changes every 30 s, and the mess rebate worked out from actual gate scans |
| Gate register | Gate device mode that keeps working with no network and syncs when it's back |
| Complaints disappear | AI sorting (English, Hindi, Hinglish), duplicate reports grouped into one incident, a visible deadline, proof of fix, reopen within 7 days |
| "Did my payment go through?" | Pay through Razorpay (UPI, cards, net banking); the server confirms every payment with Razorpay directly before it counts, and re-checks payments whose window was closed early. Hostels without a gateway can take UPI to their own ID and confirm the UTR. Double payments become credit |
| Reports compiled by hand | Live dashboard, warden morning brief, and a repeat-fault finder that spots shared pipes and switches |

## How it works

```
Browser                                   API server (Hono, Node)                 Postgres (schema hostelhub)
───────                                   ───────────────────────                 ───────────────────────────
Supabase Auth session ──bearer token──▶   checks the token, finds the person's
                                          hostel and role
store.ts applies the action at once  ──▶  /api/action: permission check, then the ──▶ one atomic write of only the
with the rules engine, queues it          same rules engine under a per-hostel        rows that changed, guarded by
(kept across reloads when offline)        lock                                        a version number
                                     ◀──  the person's view of the hostel
                                          (students see only their own records;
                                          other students arrive anonymised)
polls /api/state every 4 s ──────────▶   204 when nothing changed
```

- **One rules engine** (`src/lib/engine.ts`) runs in both places. The server is the authority; the browser runs it first so the app responds instantly and the gate works without network. Ids the browser creates are reused by the server when they're valid; secrets (parent links, gate pass seeds) are only ever made on the server.
- **Privacy by role.** Students never receive other students' names, phone numbers or leave, or the parent link for their own leave. Wardens don't see complaints raised about staff (those go to the manager) or the audit log. Only managers confirm money.
- **Scheduled work** (hold and offer expiry, parent link timeouts, late-return alerts, deadline escalation, visitors still inside after hours, swap matching) runs on the server every minute and before each read.
- **AI** runs on the server only, with a per-hostel daily limit. Student text is masked for phone and ID numbers, wrapped as untrusted input, and every answer is checked against a schema. If AI is off, slow or wrong, the built-in rules answer instead, marked "Auto".

```
src/
  lib/
    engine.ts    every action and scheduled job; shared by browser and server
    rules.ts     pure rules: compatibility, swap cycles, rebates, deadlines, triage
    store.ts     browser store: instant apply, offline queue, sync with the server
    auth.ts      sign-in state and hostel membership
    time.ts      hostel time zone helpers (server runs in UTC)
    ai.ts        AI client with rule-based fallbacks for every call
  features/      auth/, onboarding/, student/, warden/, manager/, parent/ screens
server/
  index.ts       routes: accounts, hostel setup, join codes and invites, state, actions, parent page, AI
  hostels.ts     load, cache, lock, diff and save hostel state
  access.ts      who can run which action, and what each role can see
  auth.ts        Supabase token checks and account creation
  ai.ts          Groq / Gemini with JSON schema output
  razorpay.ts    orders, signature checks, server-to-server payment confirmation
  db.ts          connection pool and schema setup
scripts/
  e2e.ts         end-to-end check against the running API and real database (cleans up after itself)
```

## Environment

| Variable | Needed | What it is |
|---|---|---|
| `SUPABASE_URL` | yes | Project URL |
| `SUPABASE_PUBLISHABLE_KEY` | yes | Public key, used by the browser for sign-in |
| `SUPABASE_SECRET_KEY` | yes | Server only: creates accounts and checks sessions |
| `DATABASE_URL` | yes | Postgres connection string (Session pooler) |
| `GROQ_API_KEY` | no | Turns on AI. Free at console.groq.com |
| `GEMINI_API_KEY` | no | Second AI provider, used if Groq fails |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | no | Online payments. `rzp_test_` keys run in test mode |
| `RAZORPAY_WEBHOOK_SECRET` | no | Once deployed: webhook for `payment.captured` at `/api/pay/webhook` |
| `API_PORT` | no | Defaults to 8787 |

## Hosting (free): Supabase + Vercel

Everything runs in Supabase: the database (`hostelhub` schema), sign-in, and the API as one Edge Function named `hostelhub` (the same code as `server/app.ts`, bundled by `npm run build:edge`). The screens are static files on Vercel.

1. `npx supabase login` (once), then `npm run deploy:supabase` in your own terminal. It bundles the API, stores the secrets below and deploys the function, asking you to confirm each change.
2. Secrets for the function, prefixed `HH_` so they never collide with other apps in the same project: `HH_GROQ_API_KEY`, `HH_RAZORPAY_KEY_ID`, `HH_RAZORPAY_KEY_SECRET` (and optionally `HH_GEMINI_API_KEY`). The database URL and service key are provided by Supabase automatically.
3. Vercel: import the repo; set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `API_BASE=supabase`. `vercel.json` handles the rest.
4. Check it: `E2E_API=https://YOUR_REF.supabase.co/functions/v1/hostelhub npm run e2e`.

Scheduled work (expiring holds, late returns, deadlines) runs whenever anyone uses the app, so no scheduler extension is needed. Payments whose window closed early are matched when the student next opens Payments.

## Hosting on a Node server instead

In production one Node server runs the API and serves the built app from `dist/`, so the whole product is one address (`/` for the screens, `/api/*` for the API).

```bash
npm ci --include=dev && npm run build   # build step
npm start                                # start step (listens on $PORT)
```

**Render** (simplest; `render.yaml` is included): push the repo to GitHub, then Render → New → Blueprint → pick the repo, and fill in the environment variables from your `.env`. Health check: `/api/health`.

- Free plan sleeps after 15 minutes idle (first visit then takes about a minute, and reminders such as late returns wait until it wakes). Use a paid always-on instance for a real hostel.
- Run **one** instance only: hostel state is cached and locked in memory per server. Scaling out needs a shared lock first.
- Any Node 22 host works the same way (Railway, Fly.io, a VPS with `npm start` behind nginx).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Web app + API server |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Typecheck and production build to `dist/` |
| `npm run test:ui` | Browser test in headless Chrome: sign-up, hostel setup, warden invite, student join and every page per role. `UI_BASE=https://hostelhub-sand.vercel.app` tests the live site |
| `npm run e2e` | End-to-end test against the running API (creates and deletes throwaway accounts and a test hostel) |
