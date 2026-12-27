# BillMint — Free & Efficient Production Deployment Guide (Oracle Cloud Always Free)

Zero fixed monthly hosting cost, **commercial SaaS compliant**, India data residency (**DPDP Rules, 2025** friendly), and native **Chromium PDF generation** with zero serverless cold starts.

## Architecture (₹0/mo Start)

| Component | Service (Free Tier) | Region / Notes |
|---|---|---|
| **App + PDF Worker + Reverse Proxy** | Oracle Cloud Always Free (Ubuntu 22.04/24.04) + Docker + Caddy | Mumbai (`ap-mumbai-1`) or Hyderabad (`ap-hyderabad-1`). Works on both AMD64 & ARM64 (`A1.Flex`). |
| **Database** | Supabase Free (already linked) | Mumbai (`ap-south-1`). Auto-pauses after 7 days inactivity → keep-alive cron below avoids pause. |
| **Rate Limiting** | Upstash Redis Free | Configure `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`. |
| **Email** | Gmail App Password (current transport) | `sendPdfToEmailService.ts` currently uses `service: "gmail"`, so set Gmail address + App Password in `NODEMAILER_EMAIL` / `NODEMAILER_PW`. Before switching to Brevo/Resend SMTP, update the transporter to use `SMTP_HOST` / `SMTP_PORT`. |
| **Auth** | Google OAuth | Add `https://<your-domain>/api/auth/callback/google` in Google Cloud Console. |
| **Payments** | Razorpay Live | Webhook URL: `https://<your-domain>/api/payments/webhook`. |
| **Crons** | Linux `crontab` on the VPS | Hits `/api/cron/recurring`, `/api/cron/reminders`, and `/api/health`. |

---

## 1. Apply Database Migrations (`0016` & `0017`)

Before starting live traffic, ensure both `supabase/migrations/0016_audit_p0_p1_fixes.sql` and `supabase/migrations/0017_audit_followups.sql` are applied on your Supabase project *(already applied on the linked `billmint` project)*:

```bash
supabase db push
```
*(Or paste `0016_audit_p0_p1_fixes.sql` followed by `0017_audit_followups.sql` into the Supabase SQL Editor and run once.)*

---

## 2. Provision Oracle Cloud Always Free VPS

1. Create an Always Free VM in **Mumbai (`ap-mumbai-1`)** or **Hyderabad (`ap-hyderabad-1`)**.
   - Preferred: `VM.Standard.A1.Flex` (2–4 OCPU, 12–24 GB RAM — plenty for Chromium PDF batches).
2. Open ingress ports **80** and **443** (TCP, plus 443/UDP for HTTP/3) in both the **Oracle VCN Security List** and Ubuntu firewall (`sudo ufw allow 80,443/tcp`).
3. Point your domain's DNS **A record** to the VPS public IP.
4. Install Docker & Docker Compose plugin:
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker "$USER"
   newgrp docker   # or reconnect SSH so the docker group takes effect
   ```

---

## 3. Configure Environment & Deploy

Clone the repo inside `my-invoice-app/`, create `.env.production` (mode `600`):

```bash
cp .env.example .env.production
chmod 600 .env.production
```

Fill in these required production keys:

- `NEXT_PUBLIC_SITE_URL=https://yourdomain.com`
- `BETTER_AUTH_URL=https://yourdomain.com`
- `BETTER_AUTH_SECRET=<openssl rand -base64 32>`
- `GOOGLE_CLIENT_ID=...` / `GOOGLE_CLIENT_SECRET=...`
- `SUPABASE_URL=...` / `SUPABASE_SERVICE_ROLE_KEY=...`
- `UPSTASH_REDIS_REST_URL=...` / `UPSTASH_REDIS_REST_TOKEN=...`
- `NODEMAILER_EMAIL=...` / `NODEMAILER_PW=<Gmail App Password>`
- `RAZORPAY_KEY_ID=rzp_live_...` / `RAZORPAY_KEY_SECRET=...` / `RAZORPAY_WEBHOOK_SECRET=...`
- `RAZORPAY_PLAN_ID_PRO_MONTHLY=...` (and yearly/agency plan IDs from `node scripts/setup-razorpay-plans.mjs`)
- `BILLMINT_DATA_ENCRYPTION_KEY=<openssl rand -base64 32>`
- `CRON_SECRET=<openssl rand -hex 32>`
- `TRUST_PROXY_HEADERS=caddy`
- `SECURITY_ALERT_WEBHOOK_URL=<Slack or Discord incoming webhook>`
- `DOMAIN=yourdomain.com` (read by `docker-compose.yml` & `Caddyfile`)

Start the stack:

```bash
DOMAIN=yourdomain.com docker compose up -d --build
```

Verify health & Chromium binary:

```bash
curl -fsS https://yourdomain.com/api/health
docker exec billmint-app /usr/bin/chromium --version
```

---

## 4. Configure Daily Crons (Linux `crontab -e`)

All timestamps below are UTC (matching `vercel.json` IST morning schedules):

```cron
# Recurring invoices — 08:00 IST (02:30 UTC)
30 2 * * * curl -fsS -H "Authorization: Bearer YOUR_CRON_SECRET" https://yourdomain.com/api/cron/recurring >/dev/null 2>&1

# Payment reminders — 08:30 IST (03:00 UTC)
0 3 * * * curl -fsS -H "Authorization: Bearer YOUR_CRON_SECRET" https://yourdomain.com/api/cron/reminders >/dev/null 2>&1

# Keep Supabase Free project awake & verify app health
0 */12 * * * curl -fsS https://yourdomain.com/api/payments/founding-status >/dev/null 2>&1
```

---

## 5. Pre-Launch Security Checklist

- [ ] Migrations `0016_audit_p0_p1_fixes.sql` and `0017_audit_followups.sql` applied in Supabase *(done on linked `billmint`)*.
- [ ] `RAZORPAY_KEY_ID` is `rzp_live_*`, webhook secret matches Razorpay Dashboard, and `subscription.*` + `payment.*` + `refund.*` events are enabled.
- [ ] Upstash Redis configured (`UPSTASH_REDIS_REST_URL` & token).
- [ ] Gmail App Password configured (or transporter migrated before using Brevo/Resend SMTP).
- [ ] `npm audit --omit=dev` remaining items triaged before go-live.
- [ ] Promote `Content-Security-Policy-Report-Only` in `next.config.js` to enforcing `Content-Security-Policy` after checking browser console reports.
