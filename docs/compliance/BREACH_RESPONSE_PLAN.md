# BillMint — Breach Detection & Incident Response Plan

> Covers **DPDP Rules, 2025 Rule 7** (penalty cap ₹200 Cr) and **CERT-In Directions, 2022** (6-hour cyber incident reporting).

## 1. Mandatory Reporting Timelines

| Regulator / Audience | Trigger | Deadline |
| --- | --- | --- |
| **CERT-In** (`incident@cert-in.org.in`) | Listed cyber incidents (unauthorized DB/server access, data breach, DoS, malware, identity theft, compromise of cloud infra) | **Within 6 hours** of noticing or being notified |
| **Affected Users (Data Principals)** | **Any** personal data breach (no minimum threshold — even 1 misdirected invoice email counts) | **Without delay**, in clear plain language |
| **Data Protection Board of India (DPBI)** | **Any** personal data breach | Initial intimation **without delay** + detailed report **within 72 hours** |

---

## 2. Detection Sources
- Structured JSON security alerts emitted by `lib/server/securityAlert.ts` (tagged `[billmint:security-alert]`) and forwarded to `SECURITY_ALERT_WEBHOOK_URL`.
- `public.saas_audit_logs` (append-only, 12-month retention) tracking:
  - `auth.portal_escalation_blocked`
  - `admin.overview_denied`
  - `rbac.billing_denied` / `rbac.admin_portal_denied`
  - `account.data_exported` / `account.hard_deleted` / `account.delete_failed`
  - `export.ca_pack_downloaded` / `export.bulk_ca_pack_downloaded`
- Vercel Runtime Logs / Log Drains & Supabase Auth/Postgres Logs & Upstash rate-limit spikes.

---

## 3. Immediate Containment Checklist (First 60 Minutes)
1. **Assign Incident Lead** (Founder / Grievance Officer) and record the exact IST discovery timestamp (`T+0`).
2. **Stop the bleeding:**
   - Rotate compromised secrets immediately in Vercel + vendor dashboards:
     - `SUPABASE_SERVICE_ROLE_KEY`
     - `BETTER_AUTH_SECRET` (invalidates all stateless JWE session cookies immediately!)
     - `GOOGLE_CLIENT_SECRET`
     - `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`
     - `BILLMINT_DATA_ENCRYPTION_KEY` (only after decrypting/re-encrypting `brand_profiles` if exposed)
     - `UPSTASH_REDIS_REST_TOKEN` / `NODEMAILER_PW`
   - If a misdirected invoice email occurred: contact the unintended recipient immediately asking for permanent deletion and confirm receipt.
3. **Preserve Evidence (Do NOT wipe logs!):** Export relevant rows from `saas_audit_logs`, `consent_logs`, Vercel logs, and Supabase Postgres logs (retain ≥ 180 days for CERT-In, ≥ 12 months for DPDP Rules 6 & 8).
4. **Assess Scope:** Identify exact tables, record counts, categories of personal data affected (email, phone, bank/UPI, GSTIN, invoices), and affected user IDs.

---

## 4. Notification Templates

### A. Initial User Notification (Plain Language — Rule 7)
> **Subject:** Important security notice regarding your BillMint account
>
> We are writing to inform you of a security incident discovered on **[DATE, TIME IST]** that may have affected **[describe exact data fields — e.g., invoice contact details / email address]**.
>
> **What happened:** [Brief, plain-language summary]
> **What we have done:** [Containment steps, key rotations, patch deployed]
> **What you should do:** [e.g., review recent invoices, sign out & sign in again, stay alert for phishing]
> **Contact our Grievance Officer:** `[NEXT_PUBLIC_GRIEVANCE_EMAIL]`

### B. DPBI Detailed Report (Within 72 Hours)
Include:
1. Nature, extent, timing, and location of the personal data breach.
2. Categories and approximate number of affected Data Principals & records.
3. Likely consequences of the breach.
4. Mitigation & remediation measures implemented and proposed.
5. Proof of intimation sent to affected users.
6. Grievance Contact Person details.

### C. CERT-In Incident Report (Within 6 Hours)
Send to `incident@cert-in.org.in` using CERT-In's prescribed format (incident type, date/time IST, affected system IPs/hostnames, nature of compromise, immediate actions taken, contact person).

---

## 5. Post-Incident Review (Within 7 Days)
- Record root cause, timeline (`T+0` → containment → notifications), and preventive engineering fixes.
- Verify MFA on all vendor accounts (Vercel, Supabase, Razorpay, GitHub, Google Cloud).
- Re-run `e2e/dpdp-compliance.spec.ts` and confirm no secret leaks in client bundles or git history.
