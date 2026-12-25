export type CodeEntry = {
    code: string;
    type: "SAC" | "HSN";
    category: string;
    title: string;
    description: string;
    gstRate: string;
};

export const SAC_HSN_CODES: CodeEntry[] = [
    // IT & Software
    {
        code: "998314",
        type: "SAC",
        category: "IT & Software",
        title: "Software Design & Development",
        description:
            "Custom web/mobile app development, APIs, SaaS engineering, and freelance coding services.",
        gstRate: "18%",
    },
    {
        code: "998313",
        type: "SAC",
        category: "IT & Software",
        title: "IT Consulting & Support",
        description:
            "Technical architecture, DevOps consulting, cloud migration, and IT advisory services.",
        gstRate: "18%",
    },
    {
        code: "998315",
        type: "SAC",
        category: "IT & Software",
        title: "Cloud Hosting & Infrastructure",
        description:
            "Web hosting, server management, domain/DNS management, and cloud platform services.",
        gstRate: "18%",
    },
    {
        code: "998316",
        type: "SAC",
        category: "IT & Software",
        title: "IT Infrastructure & Maintenance",
        description:
            "Ongoing software maintenance, bug fixes, SLA retainers, and system administration.",
        gstRate: "18%",
    },
    {
        code: "998319",
        type: "SAC",
        category: "IT & Software",
        title: "Other IT Services (Data / QA)",
        description:
            "QA testing, data engineering, automation scripts, and miscellaneous IT services.",
        gstRate: "18%",
    },
    {
        code: "998439",
        type: "SAC",
        category: "IT & Software",
        title: "SaaS & Online Software Access",
        description:
            "Subscription-based digital tools, templates, and online software products.",
        gstRate: "18%",
    },

    // Design & Creative
    {
        code: "998391",
        type: "SAC",
        category: "Design & Creative",
        title: "Specialty Design Services",
        description:
            "UI/UX design, brand identity, graphic design, product design, and packaging design.",
        gstRate: "18%",
    },
    {
        code: "998392",
        type: "SAC",
        category: "Design & Creative",
        title: "Industrial & Product Design",
        description:
            "3D product modelling, CAD industrial design, and hardware enclosure design.",
        gstRate: "18%",
    },
    {
        code: "998399",
        type: "SAC",
        category: "Design & Creative",
        title: "Other Creative & Design Work",
        description:
            "Motion graphics, illustrations, presentation decks, and creative direction.",
        gstRate: "18%",
    },
    {
        code: "998912",
        type: "SAC",
        category: "Design & Creative",
        title: "Printing & Visual Production",
        description:
            "Print collateral, brochures, merchandise printing, and physical brand materials.",
        gstRate: "18%",
    },

    // Marketing & Content
    {
        code: "998361",
        type: "SAC",
        category: "Marketing & Content",
        title: "Advertising & Performance Marketing",
        description:
            "Meta/Google ads management, campaign strategy, agency retainers, and ad creative.",
        gstRate: "18%",
    },
    {
        code: "998362",
        type: "SAC",
        category: "Marketing & Content",
        title: "Media Buying & Ad Space",
        description:
            "Purchasing or reselling digital, print, outdoor, or influencer ad placements.",
        gstRate: "18%",
    },
    {
        code: "998363",
        type: "SAC",
        category: "Marketing & Content",
        title: "SEO, SMM & Digital Marketing",
        description:
            "Social media management, SEO audits, email marketing, and growth consulting.",
        gstRate: "18%",
    },
    {
        code: "998371",
        type: "SAC",
        category: "Marketing & Content",
        title: "Market Research & Analytics",
        description:
            "Customer surveys, competitor research, user interviews, and analytics reporting.",
        gstRate: "18%",
    },
    {
        code: "998212",
        type: "SAC",
        category: "Marketing & Content",
        title: "Public Relations (PR) Services",
        description:
            "Press releases, media outreach, reputation management, and brand communications.",
        gstRate: "18%",
    },
    {
        code: "998911",
        type: "SAC",
        category: "Marketing & Content",
        title: "Publishing & Copywriting",
        description:
            "Ghostwriting, blog articles, website copy, newsletters, and editorial writing.",
        gstRate: "18%",
    },

    // Video & Photo
    {
        code: "998386",
        type: "SAC",
        category: "Video & Photo",
        title: "Photography & Videography",
        description:
            "Product shoots, event photography, brand films, and commercial studio shoots.",
        gstRate: "18%",
    },
    {
        code: "998387",
        type: "SAC",
        category: "Video & Photo",
        title: "Photo & Video Editing",
        description:
            "Post-production, YouTube/reel editing, colour grading, retouching, and VFX.",
        gstRate: "18%",
    },
    {
        code: "999612",
        type: "SAC",
        category: "Video & Photo",
        title: "Film, Audio & Podcast Production",
        description:
            "Short films, commercials, podcast production, voice-over, and sound design.",
        gstRate: "18%",
    },

    // Consulting & Legal/CA
    {
        code: "998311",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Management & Business Consulting",
        description:
            "Strategy consulting, fractional CXO, operations advisory, and startup mentoring.",
        gstRate: "18%",
    },
    {
        code: "998312",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Financial & Business Advisory",
        description:
            "Fundraising decks, financial modelling, valuation advisory, and CFO services.",
        gstRate: "18%",
    },
    {
        code: "998221",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Audit & Financial Accounting",
        description:
            "CA audit services, bookkeeping, monthly reconciliations, and MIS reporting.",
        gstRate: "18%",
    },
    {
        code: "998231",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Tax & GST Consultancy",
        description:
            "GST filings, income tax returns, TDS compliance, and tax planning advisory.",
        gstRate: "18%",
    },
    {
        code: "998211",
        type: "SAC",
        category: "Consulting & Legal",
        title: "Legal Advisory & Drafting",
        description:
            "Contract drafting, IP/trademark filings, startup incorporation, and legal counsel.",
        gstRate: "18%",
    },
    {
        code: "998512",
        type: "SAC",
        category: "Consulting & Legal",
        title: "HR, Recruiting & Talent Search",
        description:
            "Executive search, staffing commissions, and recruitment agency placements.",
        gstRate: "18%",
    },

    // Architecture & Engineering
    {
        code: "998321",
        type: "SAC",
        category: "Architecture",
        title: "Architectural Advisory & Design",
        description:
            "Building blueprints, urban planning, spatial design, and architectural consultancy.",
        gstRate: "18%",
    },
    {
        code: "998322",
        type: "SAC",
        category: "Architecture",
        title: "Interior Design Services",
        description:
            "Residential and commercial interior styling, 3D renders, and turnkey supervision.",
        gstRate: "18%",
    },
    {
        code: "998331",
        type: "SAC",
        category: "Architecture",
        title: "Engineering Consulting",
        description:
            "Civil, structural, mechanical, and electrical engineering design & drawings.",
        gstRate: "18%",
    },

    // Education & Coaching
    {
        code: "999293",
        type: "SAC",
        category: "Education",
        title: "Commercial Training & Coaching",
        description:
            "Corporate workshops, paid bootcamps, cohort courses, and upskilling programs.",
        gstRate: "18%",
    },
    {
        code: "999299",
        type: "SAC",
        category: "Education",
        title: "Online Tutoring & Mentorship",
        description:
            "1:1 coaching, skill training, exam prep, and independent tutoring services.",
        gstRate: "18%",
    },
    {
        code: "999294",
        type: "SAC",
        category: "Education",
        title: "Formal Educational Services",
        description:
            "Recognised degree/diploma institutions (typically exempt under GST).",
        gstRate: "0% (Exempt)",
    },

    // D2C & Goods (HSN)
    {
        code: "6109",
        type: "HSN",
        category: "D2C & Goods",
        title: "T-Shirts & Knitted Apparel",
        description:
            "Cotton and blended t-shirts, singlets, and knitted tops (check threshold for 5% vs 12%).",
        gstRate: "5% / 12%",
    },
    {
        code: "8471",
        type: "HSN",
        category: "D2C & Goods",
        title: "Laptops, Computers & Units",
        description:
            "Personal computers, servers, laptops, and automatic data processing hardware.",
        gstRate: "18%",
    },
    {
        code: "8517",
        type: "HSN",
        category: "D2C & Goods",
        title: "Smartphones & Networking Gear",
        description:
            "Mobile phones, routers, modems, and telecommunication equipment.",
        gstRate: "18%",
    },
    {
        code: "4901",
        type: "HSN",
        category: "D2C & Goods",
        title: "Printed Books & Brochures",
        description:
            "Printed educational and reading books (typically exempt from GST).",
        gstRate: "0% (Exempt)",
    },
    {
        code: "3304",
        type: "HSN",
        category: "D2C & Goods",
        title: "Skincare & Beauty Products",
        description:
            "D2C cosmetics, moisturisers, sunscreens, and personal skincare items.",
        gstRate: "18%",
    },
    {
        code: "9403",
        type: "HSN",
        category: "D2C & Goods",
        title: "Furniture & Wooden Decor",
        description:
            "Office desks, chairs, shelves, and handcrafted home furniture.",
        gstRate: "18%",
    },
];

export const CATEGORIES = [
    "All",
    "IT & Software",
    "Design & Creative",
    "Marketing & Content",
    "Video & Photo",
    "Consulting & Legal",
    "Architecture",
    "Education",
    "D2C & Goods",
] as const;

export function matchesSacHsnCode(item: CodeEntry, normalizedQuery: string): boolean {
    if (!normalizedQuery) return true;
    return (
        item.code.toLowerCase().includes(normalizedQuery) ||
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.description.toLowerCase().includes(normalizedQuery) ||
        item.category.toLowerCase().includes(normalizedQuery) ||
        item.type.toLowerCase().includes(normalizedQuery)
    );
}
