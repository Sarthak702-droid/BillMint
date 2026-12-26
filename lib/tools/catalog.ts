export type ToolCategory = "documents" | "tax" | "payments";

export type ToolCatalogItem = {
    slug: string;
    title: string;
    shortTitle: string;
    description: string;
    metaTitle: string;
    metaDescription: string;
    category: ToolCategory;
    badge: string;
    keywords: string[];
    priority: number;
    faqs: { q: string; a: string }[];
};

/**
 * Single source of truth for BillMint's zero-login SEO Tools Hub.
 * Drives `app/sitemap.ts`, `ToolsHubClient`, structured data, and related links
 * so new tools can never drift out of sitemap or schema markup.
 */
export const TOOL_CATALOG: ToolCatalogItem[] = [
    {
        slug: "gst-invoice-generator",
        title: "GST Invoice Generator",
        shortTitle: "GST Invoice",
        description:
            "Create GST-compliant Tax Invoices with CGST/SGST/IGST splits, HSN/SAC codes, and dynamic UPI QR codes. Print or save as A4 PDF with zero login.",
        metaTitle: "Free GST Invoice Generator India (A4 PDF + UPI QR) — BillMint",
        metaDescription:
            "Create GST-compliant Tax Invoices online for free with no login. Auto CGST/SGST/IGST split, HSN/SAC column, amount in words, and scannable UPI QR code.",
        category: "documents",
        badge: "Tax Invoice",
        keywords: [
            "gst invoice generator free",
            "tax invoice format india pdf",
            "cgst sgst invoice maker",
            "free gst bill maker",
        ],
        priority: 0.9,
        faqs: [
            {
                q: "Is this GST Invoice Generator completely free without login?",
                a: "Yes. You can create and print/save unlimited GST Tax Invoices directly in your browser without signing up or sharing your phone number.",
            },
            {
                q: "Does it support both intra-state (CGST/SGST) and inter-state (IGST)?",
                a: "Yes. Toggle between Intra-state (CGST + SGST) and Inter-state (IGST) and the tax breakdown and grand total update instantly.",
            },
        ],
    },
    {
        slug: "bill-of-supply",
        title: "Non-GST Bill of Supply",
        shortTitle: "Bill of Supply",
        description:
            "Generate clean Bills of Supply for unregistered freelancers, composition dealers, and exempt goods or services — zero tax lines, instant PDF.",
        metaTitle: "Free Bill of Supply Generator (Non-GST Invoice) — BillMint",
        metaDescription:
            "Create a Non-GST Bill of Supply PDF free with no signup. Built for Indian freelancers below GST threshold, composition dealers, and exempt supplies.",
        category: "documents",
        badge: "Non-GST",
        keywords: [
            "bill of supply format india",
            "non gst invoice generator",
            "composition dealer bill format",
            "freelance invoice without gst",
        ],
        priority: 0.85,
        faqs: [
            {
                q: "Who should issue a Bill of Supply instead of a Tax Invoice?",
                a: "Businesses registered under the GST Composition Scheme, suppliers of exempt goods/services, and unregistered freelancers below the GST threshold issue a Bill of Supply without charging GST.",
            },
            {
                q: "Can I add a UPI QR code on a Non-GST Bill of Supply?",
                a: "Yes. Enter your UPI ID to automatically embed a scannable payment QR code on the printed PDF.",
            },
        ],
    },
    {
        slug: "quotation-maker",
        title: "Quotation / Estimate Maker",
        shortTitle: "Quotation",
        description:
            "Send professional price quotations and project estimates with validity dates, optional GST, and client acceptance blocks in seconds.",
        metaTitle: "Free Quotation & Estimate Maker India (PDF) — BillMint",
        metaDescription:
            "Build clean business quotations and project estimates online for free. Add validity date, GST/Non-GST items, terms, and save as an A4 PDF.",
        category: "documents",
        badge: "Estimate",
        keywords: [
            "quotation maker india",
            "free estimate generator pdf",
            "business quotation format gst",
            "price quote generator online",
        ],
        priority: 0.85,
        faqs: [
            {
                q: "What should a business quotation include in India?",
                a: "Include quote number, issue date, validity period, seller and client details, itemized scope/pricing, applicable GST, and payment terms or advance percentage.",
            },
            {
                q: "Can I include GST rates on my quotation?",
                a: "Yes. Enable GST to show taxable value, CGST/SGST or IGST, and the final estimated total.",
            },
        ],
    },
    {
        slug: "proforma-invoice",
        title: "Proforma Invoice Generator",
        shortTitle: "Proforma",
        description:
            "Issue pre-supply proforma invoices with PO reference numbers, advance payment terms, and embedded UPI QR codes before final billing.",
        metaTitle: "Free Proforma Invoice Generator India (PDF + UPI QR) — BillMint",
        metaDescription:
            "Generate a GST-ready Proforma Invoice PDF free with no login. Include PO number, advance payment % due, bank/UPI QR, and validity notes.",
        category: "documents",
        badge: "Advance Bill",
        keywords: [
            "proforma invoice generator india",
            "proforma invoice format pdf",
            "advance payment invoice india",
            "gst proforma bill maker",
        ],
        priority: 0.85,
        faqs: [
            {
                q: "Is a Proforma Invoice a legal GST Tax Invoice?",
                a: "No. A Proforma Invoice is a preliminary bill sent before supply or advance payment. Issue a final Tax Invoice once the supply is completed or payment is finalized as required under GST rules.",
            },
            {
                q: "Can I specify an advance payment percentage?",
                a: "Yes. You can note the PO number and advance payment terms directly inside the Proforma Invoice builder.",
            },
        ],
    },
    {
        slug: "delivery-challan",
        title: "Delivery Challan Generator",
        shortTitle: "Delivery Challan",
        description:
            "Create GST-ready Delivery Challans for goods movement, job work, or approval shipments with vehicle number, transporter, and E-Way reference.",
        metaTitle: "Free Delivery Challan Generator India (GST Format PDF) — BillMint",
        metaDescription:
            "Create printable Delivery Challans online free. Add transporter name, vehicle number, E-Way Bill ref, HSN codes, quantities, and reason for supply.",
        category: "documents",
        badge: "Logistics",
        keywords: [
            "delivery challan format india",
            "gst delivery challan generator",
            "challan pdf maker online",
            "job work delivery challan",
        ],
        priority: 0.8,
        faqs: [
            {
                q: "When is a Delivery Challan used under GST?",
                a: "A Delivery Challan is used for transporting goods without an immediate sale — such as job work, stock transfer, supply on approval, or liquid gas/bulk dispatch.",
            },
            {
                q: "Can I add vehicle and E-Way Bill numbers?",
                a: "Yes. Dedicated dispatch fields let you record transporter details, vehicle number, E-Way Bill reference, and reason for supply.",
            },
        ],
    },
    {
        slug: "rent-receipt-generator",
        title: "Rent Receipt Generator (HRA)",
        shortTitle: "Rent Receipt",
        description:
            "Generate monthly, quarterly, or full-year HRA rent receipts with landlord PAN, property address, and revenue stamp reminder — ready to print for payroll.",
        metaTitle: "Free Rent Receipt Generator India for HRA Tax Exemption — BillMint",
        metaDescription:
            "Generate free HRA rent receipts online in India. Enter tenant, landlord PAN, property address, and period to print monthly, quarterly, or yearly receipts.",
        category: "documents",
        badge: "HRA Tax",
        keywords: [
            "rent receipt generator india",
            "hra rent receipt format pdf",
            "monthly rent receipt generator",
            "free rent receipt for income tax",
        ],
        priority: 0.9,
        faqs: [
            {
                q: "When is landlord PAN mandatory on a rent receipt?",
                a: "Under Indian income tax rules, if your annual rent exceeds ₹1,00,000 (about ₹8,334/month), quoting your landlord's PAN is required to claim HRA exemption.",
            },
            {
                q: "Do rent receipts need a ₹1 revenue stamp?",
                a: "For cash rent payments above ₹5,000 per receipt, a ₹1 revenue stamp signed across by the landlord is standard practice. Online/UPI/bank transfers generally do not require one.",
            },
        ],
    },
    {
        slug: "freelance-receipt",
        title: "Freelance Payment Receipt",
        shortTitle: "Freelance Receipt",
        description:
            "Create polished payment receipts and milestone notes for freelance clients with optional TDS deduction (194J/194C), UTR/UPI ref, and net received.",
        metaTitle: "Free Freelance Payment Receipt Generator India (with TDS) — BillMint",
        metaDescription:
            "Generate clean freelance payment receipts & contract notes online. Calculate TDS deduction, show gross vs net received, add UTR/UPI ref, and print as PDF.",
        category: "documents",
        badge: "Freelancers",
        keywords: [
            "freelance payment receipt generator",
            "freelancer receipt format india",
            "payment receipt with tds",
            "independent contractor receipt pdf",
        ],
        priority: 0.85,
        faqs: [
            {
                q: "Can I show TDS deducted by my client on the receipt?",
                a: "Yes. Enter the TDS rate (e.g., 10% under 194J or 1%–2% under 194C) and the receipt clearly shows gross fee, TDS withheld, and net amount received.",
            },
            {
                q: "Is a payment receipt different from a tax invoice?",
                a: "Yes. A payment receipt confirms money has been received against a milestone or invoice, including payment date, method, and transaction reference (UTR/UPI Ref).",
            },
        ],
    },
    {
        slug: "gst-calculator",
        title: "GST Calculator",
        shortTitle: "GST Calculator",
        description:
            "Calculate GST exclusive or inclusive amounts in ₹ with automatic CGST + SGST (intra-state) or IGST (inter-state) breakdown and amount in words.",
        metaTitle: "Free GST Calculator India (CGST, SGST & IGST) — BillMint",
        metaDescription:
            "Calculate GST exclusive or inclusive amounts in ₹ with automatic CGST + SGST (intra-state) or IGST (inter-state) breakdown and Lakhs/Crores words.",
        category: "tax",
        badge: "Tax & GST",
        keywords: [
            "gst calculator india",
            "cgst sgst calculator",
            "igst calculator",
            "gst inclusive exclusive calculator",
        ],
        priority: 0.9,
        faqs: [
            {
                q: "How do I calculate GST-inclusive base price?",
                a: "Divide the GST-inclusive total by (1 + GST rate / 100). For example, ₹11,800 including 18% GST gives a base price of ₹10,000 and GST of ₹1,800.",
            },
            {
                q: "When do I charge CGST + SGST vs IGST?",
                a: "Charge CGST + SGST (split 50/50) when supplier and place of supply are in the same state, and IGST when they are in different states.",
            },
        ],
    },
    {
        slug: "tds-calculator",
        title: "TDS Calculator India",
        shortTitle: "TDS Calculator",
        description:
            "Instant TDS deduction estimates for freelancers, agencies, and vendors across Sections 194J, 194C, 194H, 194I, and 194O — with PAN/No-PAN checks.",
        metaTitle: "Free TDS Calculator India (194J, 194C, 194H, 194I) — BillMint",
        metaDescription:
            "Calculate TDS deduction and net receivable amount for Indian freelancers and businesses across 194J, 194C, 194H, 194I, and 194O with PAN checks.",
        category: "tax",
        badge: "Income Tax",
        keywords: [
            "tds calculator india",
            "194j tds calculator",
            "194c tds rate calculator",
            "freelancer tds calculator",
        ],
        priority: 0.85,
        faqs: [
            {
                q: "Is TDS calculated on the GST portion of an invoice?",
                a: "No. If GST is shown separately on the invoice, TDS is generally deducted only on the taxable value (excluding GST), per CBDT circular guidelines.",
            },
            {
                q: "What happens if PAN is not provided?",
                a: "Under Section 206AA, failure to furnish a valid PAN attracts TDS at 20% or the applicable rate, whichever is higher.",
            },
        ],
    },
    {
        slug: "gst-late-fee-calculator",
        title: "GST Late Fee & Interest",
        shortTitle: "GST Late Fee",
        description:
            "Estimate GSTR-3B and GSTR-1 late filing fees (including Nil return rates and caps) plus 18% p.a. interest on delayed net tax payable.",
        metaTitle: "Free GST Late Fee & Interest Calculator India (GSTR-3B / 1) — BillMint",
        metaDescription:
            "Calculate GSTR-3B and GSTR-1 late fee and 18% p.a. interest on overdue GST payments in India with Nil return and standard daily fee caps.",
        category: "tax",
        badge: "Compliance",
        keywords: [
            "gst late fee calculator",
            "gstr 3b late fee interest calculator",
            "gst interest calculator 18 percent",
            "nil return late fee gst",
        ],
        priority: 0.8,
        faqs: [
            {
                q: "What is the standard daily late fee for GSTR-3B?",
                a: "For regular returns with tax liability, the late fee is typically ₹50/day (₹25 CGST + ₹25 SGST). For Nil returns, it is typically ₹20/day (₹10 CGST + ₹10 SGST), subject to turnover-based statutory caps.",
            },
            {
                q: "What is the interest rate on late GST payment?",
                a: "Delayed net cash tax liability attracts interest at 18% per annum under Section 50 of the CGST Act, calculated on the number of delayed days.",
            },
        ],
    },
    {
        slug: "sac-code-finder",
        title: "SAC & HSN Finder",
        shortTitle: "SAC / HSN Finder",
        description:
            "Search curated Indian service (SAC) and goods (HSN) codes with typical GST rates and 1-click copy for your invoices.",
        metaTitle: "Free HSN & SAC Code Finder India (with GST Rates) — BillMint",
        metaDescription:
            "Search Indian SAC and HSN codes with typical GST rates for software, design, consulting, marketing, and goods. 1-click copy for GST invoices.",
        category: "payments",
        badge: "Codes",
        keywords: [
            "sac code finder",
            "hsn code finder india",
            "sac code for software development",
            "gst rate hsn lookup",
        ],
        priority: 0.9,
        faqs: [
            {
                q: "What is the SAC code for software development and IT services?",
                a: "998314 is the most widely used SAC code for custom software design and development services in India, typically taxed at 18% GST.",
            },
            {
                q: "When is HSN/SAC mandatory on GST invoices?",
                a: "Businesses with turnover up to ₹5 crore generally report 4-digit HSN/SAC codes for B2B invoices, while those above ₹5 crore report 6-digit codes.",
            },
        ],
    },
    {
        slug: "upi-qr-generator",
        title: "UPI QR Generator",
        shortTitle: "UPI QR",
        description:
            "Create scannable NPCI UPI payment QR codes compatible with GPay, PhonePe, Paytm, and BHIM. Export SVG or copy the upi://pay link.",
        metaTitle: "Free UPI QR Code Generator with Amount (GPay/PhonePe/Paytm) — BillMint",
        metaDescription:
            "Generate scannable NPCI UPI QR codes with a fixed INR amount and invoice note. Works with GPay, PhonePe, Paytm, and BHIM. Download SVG free.",
        category: "payments",
        badge: "NPCI URI",
        keywords: [
            "upi qr code generator",
            "upi payment qr with amount",
            "npci upi qr maker",
            "free upi qr svg download",
        ],
        priority: 0.9,
        faqs: [
            {
                q: "Does this UPI QR code work with GPay, PhonePe, Paytm, and BHIM?",
                a: "Yes. It generates a standard NPCI `upi://pay` URI that scans directly in GPay, PhonePe, Paytm, BHIM, Amazon Pay, and bank UPI apps.",
            },
            {
                q: "Is my UPI ID uploaded to any server?",
                a: "No. The QR code is rendered entirely inside your browser using SVG — your payment details never leave your device.",
            },
        ],
    },
];

export const TOOL_SLUGS = TOOL_CATALOG.map((t) => t.slug);

export function getToolBySlug(slug: string): ToolCatalogItem | undefined {
    return TOOL_CATALOG.find((t) => t.slug === slug);
}

export function getRelatedTools(slug: string, limit = 4): ToolCatalogItem[] {
    const current = getToolBySlug(slug);
    if (!current) return TOOL_CATALOG.slice(0, limit);
    const sameCategory = TOOL_CATALOG.filter(
        (t) => t.slug !== slug && t.category === current.category
    );
    const others = TOOL_CATALOG.filter(
        (t) => t.slug !== slug && t.category !== current.category
    );
    return [...sameCategory, ...others].slice(0, limit);
}

export const TOOL_CATEGORIES: { id: "all" | ToolCategory; label: string }[] = [
    { id: "all", label: "All Tools" },
    { id: "documents", label: "Documents & Bills" },
    { id: "tax", label: "Tax & Compliance" },
    { id: "payments", label: "Payments & Codes" },
];
