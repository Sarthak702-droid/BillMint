<div align="center">

<img src="./assets/readme/hero-banner.svg" alt="BillMint — Bill in 30 seconds. Get paid via UPI." width="100%" />

<br />

<p>
  <a href="#-the-story"><strong>The Story</strong></a> ·
  <a href="#-features-deep-dive"><strong>Features</strong></a> ·
  <a href="#-free-mini-tools"><strong>Mini-Tools</strong></a> ·
  <a href="#-free-vs-pro"><strong>Pricing</strong></a> ·
  <a href="#-architecture"><strong>Architecture</strong></a> ·
  <a href="#-quick-start"><strong>Quick Start</strong></a>
</p>

![Next.js 15](https://img.shields.io/badge/Next.js-15.3.8-0F172A?style=for-the-badge&logo=next.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.2-0F172A?style=for-the-badge&logo=typescript&logoColor=3178C6)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-3.3.5-0F172A?style=for-the-badge&logo=tailwind-css&logoColor=38BDF8)
![UPI QR](https://img.shields.io/badge/UPI_QR-Dynamic_SVG-047857?style=for-the-badge&logo=upi&logoColor=white)
![GST Ready](https://img.shields.io/badge/Indian_GST-CGST_·_SGST_·_IGST-047857?style=for-the-badge)
![License MIT](https://img.shields.io/badge/License-MIT-1E293B?style=for-the-badge)

</div>

---

## 📖 The Story

> **It's 11:45 PM on a Friday.**
> You just wrapped a sprint for a client in Mumbai. You open an invoice app to send the bill.
>
> *Enter your mobile number. Enter OTP. Create an account. Choose your industry. Verify email.*
> Tomorrow morning, **three sales reps call you**.
>
> You close the tab and open Canva. You drag boxes around for 20 minutes, forget whether to charge **CGST + SGST** or **IGST**, Google the SAC code for software design again, type your bank account number manually, export a blurry PDF, and wait 12 days because your client hates typing IFSC codes on their phone.

**That's why BillMint exists.**

No forced OTP. No spam calls. No heavy accounting bloat.
Just open the page, build a crisp **GST Tax Invoice** or **Non-GST Bill of Supply**, lock the exact **₹ amount** inside a **scannable UPI QR code**, and send it on **WhatsApp** in under **30 seconds**.

> **Start free with no account — sign in with Google or email only when you want Cloud Sync, Auto Reminders, or Pro.**

---

## ⚡ The 30-Second Fix

<p align="center">
  <img src="./assets/readme/upi-gst-flow.svg" alt="BillMint 4-step workflow: GSTIN auto-detect, 1-tap SAC & GST chips, Dynamic UPI QR, WhatsApp share" width="100%" />
</p>

| Pain Point | Old Way (Word / Canva / Bloated Apps) | The **BillMint** Way |
| :--- | :--- | :--- |
| **Starting an invoice** | Forced phone number, OTP, sales calls | **Zero login to start.** Open & bill immediately. |
| **Repeat billing** | Retype business name, GSTIN, UPI every time | **Save as My Default** — pre-fills in 1 click. |
| **GST math & states** | Manual CGST+SGST vs IGST guessing | **GSTIN auto-detects State** across 36 Indian States/UTs. |
| **SAC & tax rates** | Google *"SAC code for freelance design"* | **1-tap chips:** `998314`, `998313`, `0%–28%`, `Net 15`. |
| **Getting paid fast** | Client manually types A/C No. + IFSC | **Dynamic UPI QR SVG** inside every PDF with locked `₹`. |
| **Sending the bill** | Download → find file → type long message | **1-click WhatsApp Share** with pre-filled message. |
| **Month-end CA work** | Manually copy figures from 20 PDFs | **CA-ready GST CSV export** with all 11 columns. |
| **Privacy** | Client list uploaded to someone's cloud | **AES-GCM 256 encrypted** in your own browser. |

---

## 🎯 Who BillMint Is Built For

- **Freelancers & Creators** — Developers, UI/UX designers, video editors, copywriters, tutors who want to bill fast and get paid on UPI without Canva pain.
- **Small Agencies & Consultants** — 1–5 person shops that need accurate **CGST/SGST vs IGST** splits, SAC codes, saved clients, and clean CA CSV exports.
- **Instagram & WhatsApp D2C Sellers** — Home bakers, boutiques, and resellers who want a clean **Bill of Supply (Non-GST)** + instant WhatsApp share.
- **Local Service Providers** — Photographers, event planners, repair/AMC vendors who refuse OTP spam calls and want mobile-ready invoices.

---

## ✨ Features Deep Dive

Click any chapter to expand:

<details>
<summary><strong>1. 📲 Dynamic UPI QR Code &amp; Bank/IFSC Block</strong></summary>

<br />

- Renders a **vector SVG QR code** (`qrcode.react`) inside both the live preview and Puppeteer PDF — razor-sharp at any zoom level and printer DPI.
- Generates the standard NPCI URI automatically:
  ```text
  upi://pay?pa=<UPI_ID>&pn=<PAYEE_NAME>&am=<TOTAL_2_DECIMALS>&cu=INR&tn=<INVOICE_NUMBER>
  ```
- Displays **`Scan & Pay via UPI`** with exact payable `₹` amount and accepted apps (`GPay • PhonePe • Paytm • BHIM`).
- Adds a **clickable mobile `Pay ₹… via UPI` button** on screen (automatically hidden when printing/PDF).
- Optional **Bank Name, Account Name, Account No., and IFSC Code** block right alongside.

</details>

<details>
<summary><strong>2. 🇮🇳 Smart Indian GST Engine &amp; Indian Numbering</strong></summary>

<br />

- **Dual Mode Toggle:** Switch instantly between **Tax Invoice (GST)** and **Bill of Supply (Non-GST)** — hides GSTIN, HSN/SAC, and tax split rows and changes the heading cleanly.
- **All 36 Indian States &amp; UTs** + `97 - Other Territory` with official 2-digit GST State Codes.
- **GSTIN Auto-Detect:** Type a 15-char GSTIN (e.g., `21...` Odisha, `27...` Maharashtra) and BillMint automatically detects the State and compares Seller State vs Place of Supply:
  - Same state → splits equally into **CGST + SGST**.
  - Different state → applies **IGST**.
- **Indian Financial Year Numbering:** Auto-generates `BM/26-27/001` (April–March FY) and increments sequentially.
- **`en-IN` Formatting &amp; Words:** Amounts display as **`₹1,25,000.00`** and convert to **Lakhs &amp; Crores** (`"Rupees One Lakh Twenty-Five Thousand Only"`).
- **1-Tap Presets:** Due Date (`Today`, `Net 7`, `Net 15`, `Net 30`), SAC codes (`998314`, `998313`, `998311`, `998391`, `998361`), and GST rates (`0%`, `5%`, `12%`, `18%`, `28%`).
- **Reverse Charge (Yes/No)** toggle included.

</details>

<details>
<summary><strong>3. 📄 13 Shared A4 Templates + Zero-Cost Print Fallback</strong></summary>

<br />

- Every layout (`Classic`, `Modern`, `Sidebar`, `BoldHeader`, `Minimal`, `Letterhead`, `Compact`, `TwoTone`, `Bordered`, `LeftRail`, `Statement`, `Corner`, `Column`) is shared between **Live Preview** and **Puppeteer PDF** — zero visual drift.
- **Embedded Local Fonts + `₹` Glyph (`U+20B9`):** `scripts/build-pdf-css.mjs` compiles Tailwind CSS + `@fontsource/*` WOFF2 fonts inline into `lib/pdfStyles.generated.ts` — zero network requests at PDF render time.
- **Zero-Cost `@media print` Fallback:** Dedicated A4 zero-margin print stylesheet (`print-color-adjust: exact`) works even on ₹0 serverless free tiers if Chromium times out.
- **Tasteful Viral Footer:** Subtle `Created with BillMint · Instant GST & UPI Invoicing` line on free PDFs, automatically removed for **Pro**.

</details>

<details>
<summary><strong>4. 🔒 Local-First Privacy (Zero-Login Free Tier)</strong></summary>

<br />

- Drafts, saved invoices, address book, **Business Default Profile**, and Pro state are stored **only inside your browser** encrypted with **AES-GCM 256** (`Web Crypto API` non-extractable key).
- No phone OTP, no third-party tracking of client details, no surprise sales calls.
- Click-to-edit directly on the live preview jumps straight to the matching form field.

</details>

<details>
<summary><strong>5. 💬 1-Click WhatsApp Share &amp; CA-Ready GST CSV Export</strong></summary>

<br />

- **Share on WhatsApp:** Opens `https://wa.me/91XXXXXXXXXX?text=...` (auto-prefixes `91` for 10-digit Indian numbers) with a crisp payment message including Invoice No., `₹` Total, Due Date, and UPI ID.
- **CA-Ready CSV Export:** One row per line item with Indian accounting columns:
  `Invoice Number`, `Date`, `Client Name`, `Client GSTIN`, `Place of Supply`, `HSN/SAC`, `Taxable Value`, `CGST`, `SGST`, `IGST`, `Total Invoice Value`.

</details>

---

## 🧰 Free Mini-Tools

Zero-login utilities built under `/en/tools` to solve everyday Indian freelancer tasks:

| Tool | Route | What It Does |
| :--- | :--- | :--- |
| **GST Calculator** | `/en/tools/gst-calculator` | Add (exclusive) or remove (inclusive) GST at `0–28%` with live CGST+SGST vs IGST split & Lakhs/Crores words. |
| **SAC / HSN Code Finder** | `/en/tools/sac-code-finder` | Search **37 curated Indian codes** across IT, Design, Marketing, Photo/Video, Consulting, Architecture, Education & D2C with 1-click Copy. |
| **Instant UPI QR Generator** | `/en/tools/upi-qr-generator` | Generate a scannable `upi://pay` vector QR code, download as SVG, or copy the payment link. |

---

## 💎 Free vs Pro

> **Why we only ask for login on Pro:** Free stays genuinely zero-login and local-first. Optional Google/Email sign-in only exists when you want **Cloud Sync across devices, Auto Payment Reminders, or Monthly CA Packs**.

| Plan | Price | Best For | Key Highlights |
| :--- | :--- | :--- | :--- |
| **Free** | **₹0 forever** | Students, freelancers, D2C trial | Zero login, unlimited GST & Non-GST PDFs, Dynamic UPI QR, auto CGST/SGST/IGST, WhatsApp share, single CSV/JSON export, saved local profile. |
| **Pro** *(Recommended)* | **₹199/mo** or **₹1,499/yr** *(Save 37%)* | Active freelancers & consultants | **Available now:** Remove `Created with BillMint` footer via license key. *(Coming soon: Cloud Sync, Paid/Unpaid/Overdue tracker, Auto Payment Reminders, Recurring Invoices, Monthly CA Zip Pack.)* |
| **Agency / Studio** | **₹499/mo** or **₹3,999/yr** | 2–10 person teams | Multi-brand profiles, team access, bulk CA pack, priority reminders. |
| **Founding Lifetime** | **₹2,499 one-time** | First 100 early adopters | Instant license-key unlock (`BM-PRO-XXXX-XXXX`) removing the PDF footer today. |

Explore live plans & early-access waitlist on **`/en/pricing`**.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    A["Invoice Form\n(RHF + 1-Tap Presets)"] --> B["Zod Validation\n(GSTIN · UPI · IFSC · State)"]
    B --> C["ChargesContext\n(Auto CGST+SGST / IGST\nen-IN & Lakhs/Crores)"]
    C --> D["13 Shared React Templates\n+ UpiQrBlock (QRCodeSVG)"]
    D --> E["Live Preview\n(Click-to-Edit)"]
    D --> F["Puppeteer PDF Pipeline\n(Inlined PDF_TAILWIND_CSS + ₹)"]
    D --> G["Zero-Cost @media print\n(A4 Edge-to-Edge Fallback)"]
    B --> H["AES-GCM 256 Local Store\n(Drafts · Profile · Pro Key)"]
    C --> I["WhatsApp wa.me + CA CSV Export"]
```

---

## 🚀 Quick Start

```bash
# 1. Enter the Next.js app directory
cd my-invoice-app

# 2. Install dependencies
npm install

# 3. Compile embedded PDF Tailwind CSS + fonts (also runs automatically on predev/prebuild)
npm run build:pdf-css

# 4. Start the local dev server
npm run dev
```

Open **`http://localhost:3000/en`** in your browser.

<details>
<summary><strong>Production Build &amp; Type Check Commands</strong></summary>

```bash
cd my-invoice-app
npx tsc --noEmit          # TypeScript verification
npm run build:pdf-css     # Rebuild lib/pdfStyles.generated.ts
npm run build             # Next.js 15 production build
```

</details>

<details>
<summary><strong>Project Structure (Key Files)</strong></summary>

```text
BillMint/
├── assets/readme/                 # Self-hosted animated SVG visuals
├── GEMINI.md                      # Repository architecture map
└── my-invoice-app/                # Next.js 15 App Router app
    ├── app/[locale]/
    │   ├── page.tsx               # Invoice builder + landing copy
    │   ├── pricing/               # Free / Pro / Agency / Founding Lifetime
    │   ├── guide/                 # Product walkthrough page
    │   └── tools/                 # GST Calculator, SAC Finder, UPI QR Maker
    ├── app/api/
    │   ├── invoice/generate/      # Puppeteer PDF endpoint
    │   ├── invoice/export/        # CA-ready CSV / JSON / XML export
    │   └── waitlist/              # Zod-validated Pro waitlist endpoint
    ├── app/components/templates/invoice-pdf/
    │   ├── UpiQrBlock.tsx         # Pure vector SVG UPI QR component
    │   ├── TemplateFrame.tsx      # A4 sheet + subtle viral footer
    │   ├── parts/index.tsx        # Shared GST/UPI blocks across all 13 layouts
    │   └── layouts/*.tsx          # 13 A4 invoice layouts
    ├── contexts/                  # Invoice, Charges, Signature, Wizard state
    ├── lib/
    │   ├── schemas.ts             # Zod InvoiceSchema
    │   ├── indianStates.ts        # 36 Indian States/UTs + GSTIN/UPI/IFSC regex
    │   ├── invoiceNumber.ts       # FY numbering (BM/26-27/001)
    │   ├── businessProfile.ts     # Encrypted default business profile
    │   ├── proStore.ts            # Local Pro license & waitlist store
    │   └── helpers.ts             # en-IN, Lakhs/Crores words, WhatsApp URL
    ├── scripts/build-pdf-css.mjs  # Offline Tailwind + @fontsource compiler
    └── LICENSE                    # MIT License (preserved)
```

</details>

---

## 🗺️ Roadmap

- [x] Full **BillMint** white-label rebrand & Obsidian + Emerald fintech UI
- [x] Indian GST engine (36 states, GSTIN auto-detect, CGST+SGST / IGST, FY numbering)
- [x] Dynamic **UPI QR Code (`QRCodeSVG`)** inside all 13 PDF templates + mobile link
- [x] 1-tap presets (Due Date, SAC codes, GST rates) & **Save as My Default** profile
- [x] 1-click **WhatsApp Share** & **CA-ready GST CSV export**
- [x] Zero-cost **`@media print` A4 fallback**
- [x] Free SEO mini-tools (`/en/tools`) & `/en/pricing` with Pro waitlist + license key
- [ ] Optional Google / Email Magic Link login for Cloud Sync
- [ ] Paid / Unpaid / Overdue dashboard & Monthly Revenue view
- [ ] Automated WhatsApp / Email payment reminders (Razorpay UPI AutoPay)
- [ ] 1-click Monthly CA Zip Pack (GSTR-1 Excel + zipped PDFs)

---

## 📄 License

Distributed under the **MIT License**. See [`my-invoice-app/LICENSE`](./my-invoice-app/LICENSE) for details.

<img src="./assets/readme/footer-wave.svg" alt="Built with precision for India's freelancers, creators & independent businesses." width="100%" />
