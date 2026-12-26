/**
 * Central DPDP Rules, 2025 & Razorpay compliance configuration.
 * Keep this as the single source of truth for notice versioning,
 * Grievance Officer details (Rule 9), retention periods, and processors.
 */

export const PRIVACY_NOTICE_VERSION = "2026-12-26";
export const PRIVACY_LAST_UPDATED = "26 December 2026";
export const TERMS_LAST_UPDATED = "26 December 2026";
export const REFUND_POLICY_LAST_UPDATED = "26 December 2026";

export type ConsentPurpose =
    | "account_auth"
    | "cloud_sync"
    | "waitlist_marketing"
    | "payment_reminders"
    | "billing";

export const CONSENT_PURPOSE_LABELS: Record<ConsentPurpose, string> = {
    account_auth: "Google Sign-In & Account Authentication",
    cloud_sync: "Encrypted Cloud Sync (Invoices & Contacts)",
    waitlist_marketing: "Pro Early-Access & Product Updates",
    payment_reminders: "Automated Client Payment Reminders",
    billing: "Razorpay Subscription & Tax Billing",
};

export type GrievanceContact = {
    entityName: string;
    officerName: string;
    email: string;
    address: string;
    responseSla: string;
    isConfigured: boolean;
};

export function getGrievanceContact(): GrievanceContact {
    const entityName =
        process.env.NEXT_PUBLIC_LEGAL_ENTITY_NAME?.trim() || "BillMint";
    const officerName =
        process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME?.trim() ||
        "Grievance Officer, BillMint";
    const email =
        process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL?.trim() ||
        "privacy@billmint.in";
    const address =
        process.env.NEXT_PUBLIC_BUSINESS_ADDRESS?.trim() ||
        "India";

    const isConfigured = Boolean(
        process.env.NEXT_PUBLIC_LEGAL_ENTITY_NAME?.trim() &&
            process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME?.trim() &&
            process.env.NEXT_PUBLIC_BUSINESS_ADDRESS?.trim()
    );

    return {
        entityName,
        officerName,
        email,
        address,
        responseSla: "Acknowledgement within 24 hours; resolution within 15 days (within DPDP statutory timelines).",
        isConfigured,
    };
}

export type DataProcessorEntry = {
    vendor: string;
    role: string;
    dataShared: string;
    region: string;
    dpaStatus: string;
};

export const DATA_PROCESSORS: DataProcessorEntry[] = [
    {
        vendor: "Vercel Inc.",
        role: "Application Hosting & Serverless Runtime",
        dataShared: "HTTP request metadata, transient invoice PDF rendering payload",
        region: "Mumbai, India (bom1)",
        dpaStatus: "Standard DPA",
    },
    {
        vendor: "Supabase Inc.",
        role: "Managed PostgreSQL Database",
        dataShared: "Waitlist emails, paid-tier synced invoices, brand profiles, team roles, audit & consent logs",
        region: "Mumbai, India (ap-south-1 recommended)",
        dpaStatus: "Standard DPA",
    },
    {
        vendor: "Razorpay Software Pvt. Ltd.",
        role: "Payment Processing (Pro & Agency Plans)",
        dataShared: "Order ID, INR amount, payer email/name, payment status",
        region: "India",
        dpaStatus: "Merchant Agreement & DPA",
    },
    {
        vendor: "Google LLC (OAuth 2.0)",
        role: "Optional Sign-In Authentication",
        dataShared: "Name, email address, email verification status",
        region: "Global",
        dpaStatus: "Google API Terms",
    },
    {
        vendor: "Upstash Inc.",
        role: "Distributed Rate Limiting (Redis)",
        dataShared: "Short-lived rate-limit counters keyed by hashed/transient IP or user ID",
        region: "Configured region (ap-south-1 recommended)",
        dpaStatus: "Standard DPA",
    },
    {
        vendor: "Configured SMTP Provider",
        role: "Transactional Invoice & Reminder Emails",
        dataShared: "Recipient email, invoice PDF attachment, payment reminder text",
        region: "Provider-dependent",
        dpaStatus: "Provider DPA",
    },
];

export type DataInventoryEntry = {
    category: string;
    fields: string;
    purpose: string;
    storage: string;
    retention: string;
};

export const DATA_INVENTORY: DataInventoryEntry[] = [
    {
        category: "Free Tier (Zero-Login)",
        fields: "Draft invoices, saved clients/senders, logos, UPI/bank details",
        purpose: "Generate GST Tax Invoices, Bills of Supply, and UPI QR codes locally",
        storage: "Browser IndexedDB only (AES-256-GCM non-extractable key) — never uploaded to BillMint servers",
        retention: "Until you clear browser data or delete them in-app",
    },
    {
        category: "Account Authentication",
        fields: "Google User ID, name, email, email verification flag",
        purpose: "Sign in, verify workspace role (Admin vs Team User), bind license entitlements",
        storage: "Stateless encrypted JWE session cookie (7 days)",
        retention: "Session expires in 7 days; erased on sign-out or account deletion",
    },
    {
        category: "Cloud Sync & Workspaces (Pro/Agency)",
        fields: "Invoices, client names/emails/phones, business profiles, bank/UPI details, recurring schedules, team roles",
        purpose: "Cross-device sync, automated recurring invoices, team collaboration",
        storage: "Supabase Postgres (TLS in transit, encryption at rest, RLS enabled; optional app-layer AES-256-GCM for sensitive brand fields)",
        retention: "Until deleted by you or hard-deleted via Account Deletion",
    },
    {
        category: "Payment Reminders",
        fields: "Recipient email/phone, amount due, invoice number, delivery logs",
        purpose: "Send scheduled due/overdue payment nudges with your explicit opt-in",
        storage: "Supabase Postgres (TLS + encryption at rest + RLS)",
        retention: "Until deleted by you or hard-deleted via Account Deletion",
    },
    {
        category: "Waitlist & Updates",
        fields: "Email address, selected plan, feature interest",
        purpose: "Notify you about BillMint Pro early access (only with separate opt-in consent)",
        storage: "Supabase Postgres (RLS enabled)",
        retention: "Until you withdraw consent or request deletion",
    },
    {
        category: "Billing & Tax Records",
        fields: "Order receipt, Razorpay order/payment IDs, INR amount, plan, timestamps",
        purpose: "Subscription fulfillment, GST accounting, refund & dispute reconciliation",
        storage: "Supabase Postgres (RLS enabled; personal email/signature scrubbed on erasure)",
        retention: "As required under Indian tax & accounting laws (typically up to 8 years)",
    },
    {
        category: "Security & Consent Audit Logs",
        fields: "Actor ID/role, action, resource, status, salted SHA-256 IP hash, consent notice version",
        purpose: "Security monitoring, RBAC enforcement, DPDP Rules 3, 6 & 8 compliance proof",
        storage: "Supabase Postgres (append-only, deletion blocked before 12 months)",
        retention: "Minimum 12 months (DPDP Rules 6 & 8); 180-day CERT-In log posture",
    },
];
