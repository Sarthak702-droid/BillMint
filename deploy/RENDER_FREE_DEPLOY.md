# BillMint — ₹0 No-Credit-Card Production Deploy (Render Free + Resend + Cloudflare)

Zero credit card required across the entire stack, **auto-HTTPS + 2 custom domains**, **Singapore region** (closest Render region to India), and built-in fixes for all 3 free-tier bottlenecks.

## What Was Engineered to Eliminate Free-Tier Bottlenecks

| Bottleneck | Fix Built Into Repo |
|---|---|
| **1. Chromium OOM on 512 MB RAM** | `LOW_MEMORY_MODE=true` enables constrained Chromium flags (`--no-zygote`, `--renderer-process-limit=1`, `--js-flags=--max-old-space-size=128`), skips mount warm-up in `/api/invoice/warm`, queues renders 1-at-a-time (`withPdfPage`), and closes idle Chromium after **25s** (`~165 MB` idle, `~405 MB` peak vs 512 MB limit). Combined with `NODE_OPTIONS=--max-old-space-size=256` and `PDF_SERVER_MODE=pro_only` (Free tier renders client-side via `window.print()`). |
| **2. Outbound SMTP Blocked (25/465/587)** | `sendPdfToEmailService.ts` now supports **Resend HTTPS API** (`RESEND_API_KEY`, port 443 — never blocked!) across invoice PDF send, recurring invoices, and payment reminders, with automatic Gmail SMTP fallback if `RESEND_API_KEY` is unset. |
| **3. 5 GB/mo Egress + Latency** | `render.yaml` selects `region: singapore` (closest to Mumbai Supabase `ap-south-1`). `next.config.js` sets immutable `Cache-Control` headers for `/_next/static/*`, `/assets/*`, and `/favicon.ico` so **Cloudflare Free CDN** caches static assets and stretches Render's 5 GB/mo bandwidth 4–5×. |

---

## 5-Minute Setup (Zero Card)

1. **Render Free (`render.com`):**
   - Connect GitHub repo `Sarthak702-droid/BillMint`.
   - Choose **New → Web Service** (Docker, **Region:** `Singapore`, **Plan:** `Free`, **Health Check Path:** `/api/health`) — or Blueprint using `render.yaml`.
   - Set env vars from `render.yaml` (`LOW_MEMORY_MODE=true`, `NODE_OPTIONS=--max-old-space-size=256`, `PDF_SERVER_MODE=pro_only`, `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium`, `TRUST_PROXY_HEADERS=render`).
   - Add your custom domain under **Settings → Custom Domains** (2 free with TLS).

2. **Resend Free Email (`resend.com`, 3,000 emails/mo, no card):**
   - Create an API key and set `RESEND_API_KEY=re_...`.
   - Initially you can test with `RESEND_FROM_EMAIL=BillMint <onboarding@resend.dev>` (sends only to your own Resend account email).
   - Add your domain's DNS records in Resend to send to any customer, then set `RESEND_FROM_EMAIL=BillMint <billing@yourdomain.com>`.

3. **Cloudflare Free CDN (Optional but strongly recommended):**
   - Add your domain to Cloudflare Free and proxy (`Proxied` / orange cloud) your Render CNAME/A record.
   - Change `TRUST_PROXY_HEADERS` on Render from `render` → `cloudflare` so rate limiting uses `CF-Connecting-IP`.
   - Keep SSL/TLS mode on **Full (strict)**.

4. **Free Crons + Keep-Alive (`cron-job.org`, no card):**
   - `*/14 * * * *` → `GET https://yourdomain.com/api/health` (prevents Render 15-min cold sleep; 744 hrs/mo fits under 750 free hrs!)
   - `30 2 * * *` (08:00 IST) → `GET https://yourdomain.com/api/cron/recurring` with header `Authorization: Bearer <CRON_SECRET>`
   - `0 3 * * *` (08:30 IST) → `GET https://yourdomain.com/api/cron/reminders` with header `Authorization: Bearer <CRON_SECRET>`
   - `0 */12 * * *` → `GET https://yourdomain.com/api/payments/founding-status` (keeps Supabase Free awake)

5. **Upgrade Path (When 2–3 Paying Pro Users Arrive):**
   - Move the **exact same Docker image** + `docker-compose.yml` + `Caddyfile` to a ~₹400/mo 4 GB RAM VPS and set `LOW_MEMORY_MODE=false` for always-warm ~350ms Chromium PDFs.
