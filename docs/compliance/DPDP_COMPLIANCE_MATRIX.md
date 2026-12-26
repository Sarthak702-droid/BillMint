# BillMint — DPDP Rules, 2025 & Razorpay Compliance Matrix

> **Disclaimer:** Engineering & security checklist only. Confirm final legal wording with a qualified Indian privacy lawyer before live launch.

## Statutory Timeline
- **DPDP Rules, 2025 notified:** 13 November 2025
- **Consent Manager rules active:** 13 November 2026
- **Primary compliance + penalty deadline:** **13 May 2027**
- **Penalty caps:** Rule 6 security failure up to **₹250 Cr** · Rule 7 breach reporting failure up to **₹200 Cr**

BillMint's **Zero-Login Free tier** keeps drafts, client address books, logos, and UPI details encrypted locally in IndexedDB (AES-256-GCM non-extractable key) — zero server storage of personal data. Server-side compliance applies where data touches Supabase/backend APIs.

---

## Implemented in Code (This Repo)

| Pillar | Rule | Status | Implementation |
| --- | --- | --- | --- |
| **Encryption & Masking** | Rule 6 | Done | `lib/server/fieldEncryption.ts` (AES-256-GCM `enc:v1:` optional app-layer encryption + mask/hash helpers). Integrated into `lib/server/brandStore.ts` (`accountNumber`, `upiId`, `ifscCode`, `email`, `phone`). |
| **RLS & Service-Role Isolation** | Rule 6 | Done | All 21 tables (20 existing + `consent_logs`) enforce `enable row level security` + explicit `revoke all from public, anon, authenticated` in `supabase/migrations/0013_dpdp_compliance.sql`. Browser runtime guard added to `lib/server/supabaseAdmin.ts`. |
| **12-Month Audit Log Retention** | Rules 6 & 8 | Done | `saas_audit_logs` immutability + 365-day early-delete prevention trigger in `0013_dpdp_compliance.sql`. PII scrubbing (`email`, `phone`, `upi`, `accountNumber`, `ifsc`, `gstin`, `address`, `pan`) in `lib/server/auditLog.ts`. Coverage added to `/api/admin/overview`, `/api/account/export`, `/api/account/delete`, `/api/consent`, `/api/pro/ca-pack`, `/api/agency/bulk-ca-pack`, `/api/invoice/export`. |
| **Hard Delete API (Right to Erasure)** | Rule 11 | Done | `POST /api/account/delete` + atomic `public.hard_delete_user_account` RPC. Hard-deletes `cloud_invoices`, `cloud_sync_snapshots`, `cloud_collision_tombstones`, `recurring_schedules`, `recurring_email_outbox`, `reminder_settings`, `reminder_logs`, `brand_profiles`, `team_members`, `priority_support_tickets`, `workspace_settings`, `waitlist_signups`, `idempotency_keys`. Revokes & scrubs PII from `pro_licenses`; keeps statutory `payment_orders` with `user_email`, `razorpay_signature`, and `failure_reason` scrubbed. |
| **Data Export API (JSON & ZIP)** | Rule 11 | Done | `GET /api/account/export?format=json\|zip` — available to ALL signed-in users (Free, Pro, Agency, Grace, Team Users). Never paywalled. Strips `invite_token_hash`, `razorpay_signature`, and masks license keys. |
| **Standalone Privacy Notice & Consent** | Rule 3 | Done | Dedicated `/privacy` page (separate from `/terms`), `public.consent_logs` append-only table (stores `email_hash` & `ip_hash`, never raw email/IP), `GET/POST /api/consent`, and **un-ticked-by-default** explicit checkboxes on Google Sign-in (`/login`), Waitlist (`ProModal`), and Auto Payment Reminders (`RemindersModal`). |
| **Self-Serve Rights UI** | Rule 11 | Done | `app/components/modals/account/DataPrivacySection.tsx` embedded in both `/admin` (Admin Console) and `/privacy#your-data`. |
| **Breach Alerting & Playbook** | Rule 7 + CERT-In | Done | `lib/server/securityAlert.ts` (structured JSON + optional `SECURITY_ALERT_WEBHOOK_URL`) + `docs/compliance/BREACH_RESPONSE_PLAN.md`. |
| **Legal Pages & Grievance Contact** | Rule 9 + Razorpay | Done | `/privacy`, `/terms`, `/refund-policy`, `/contact`, linked from `BaseFooter.tsx` and `app/sitemap.ts`. Configurable via env vars (`lib/legal.ts`). |

---

## Remaining Manual Ops Checklist (Dashboard Actions Required)

Complete these actions in your vendor dashboards before going live with Razorpay and ahead of **13 May 2027**:

1. **Apply DB Migration `0013_dpdp_compliance.sql`** in Supabase SQL Editor.
   - *Heads-up:* Inspect `supabase/migrations/0012_subscription_cancellation.sql` lines 350–500 before re-running from scratch — several SQL string literals (`'active'`, `'revoked'`, `''`) were missing single quotes in that earlier migration.
2. **Generate & set `BILLMINT_DATA_ENCRYPTION_KEY`** in Vercel Production env:
   ```bash
   openssl rand -base64 32
   ```
   Store a secure offline backup — losing this key makes encrypted `brand_profiles` fields unreadable.
3. **Enable MFA (2FA)** on:
   - Vercel
   - Supabase
   - Razorpay
   - GitHub
   - Google Cloud Console / OAuth Admin
4. **Supabase Region Verification:** Ensure Supabase project is hosted in **Mumbai (`ap-south-1`)** to match Vercel (`bom1` in `vercel.json`).
5. **Automated Backups / PITR:** Enable daily backups (and Point-in-Time Recovery on Pro tier) in Supabase Dashboard → Settings → Database → Backups.
6. **Sign/Accept Data Processing Agreements (DPAs):**
   - Vercel DPA (Account Settings → Legal)
   - Supabase DPA (Organization Settings → Legal)
   - Razorpay Merchant Agreement & DPA
   - Upstash DPA & SMTP provider DPA
7. **Set Grievance Officer & Legal Entity Env Vars** in Vercel Production (required for Rule 9 & Razorpay live review):
   - `NEXT_PUBLIC_LEGAL_ENTITY_NAME`
   - `NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME`
   - `NEXT_PUBLIC_GRIEVANCE_EMAIL` (e.g. `privacy@billmint.in` — ensure mailbox is monitored daily!)
   - `NEXT_PUBLIC_BUSINESS_ADDRESS` (full registered Indian address)
8. **Set `SECURITY_ALERT_WEBHOOK_URL`** (Slack / Discord / PagerDuty webhook) and configure Vercel Log Drains or Sentry for anomaly spikes.
9. **Audit Note on `cloud_invoices` JSON:** Because `merge_cloud_invoices_lww` and `claim_and_generate_recurring_invoice` inspect JSON fields inside PostgreSQL RPCs, `cloud_invoices.invoice_data` relies on Supabase AES-256 encryption at rest + TLS 1.3 in transit + strict RLS + service-role-only access. If you later move invoice merging to application code, you can extend `fieldEncryption.ts` to `cloud_invoices` as well.
