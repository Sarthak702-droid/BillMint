import type { ProPlanId } from "@/lib/plans";

export type CheckoutPlanId = Exclude<ProPlanId, "free">;
export type BillingCycle = "monthly" | "yearly" | "one_time";

export type PlanOffer = {
    plan: CheckoutPlanId;
    billingCycle: BillingCycle;
    label: string;
    displayPrice: string;
    displaySuffix: string;
    amountPaise: number;
    currency: "INR";
    durationDays: number | null;
    description: string;
};

export const PLAN_OFFERS: Record<string, PlanOffer> = {
    "pro_monthly:monthly": {
        plan: "pro_monthly",
        billingCycle: "monthly",
        label: "BillMint Pro (Monthly)",
        displayPrice: "₹199",
        displaySuffix: "/mo",
        amountPaise: 19900,
        currency: "INR",
        durationDays: 30,
        description: "Pro tier access for 30 days — Cloud Sync, Recurring, CA Pack & watermark-free PDFs.",
    },
    "pro_yearly:yearly": {
        plan: "pro_yearly",
        billingCycle: "yearly",
        label: "BillMint Pro (Yearly)",
        displayPrice: "₹1,499",
        displaySuffix: "/yr",
        amountPaise: 149900,
        currency: "INR",
        durationDays: 365,
        description: "Pro tier access for 1 year (save 37%) — Cloud Sync, Recurring, CA Pack & watermark-free PDFs.",
    },
    "agency:monthly": {
        plan: "agency",
        billingCycle: "monthly",
        label: "BillMint Agency / Studio (Monthly)",
        displayPrice: "₹499",
        displaySuffix: "/mo",
        amountPaise: 49900,
        currency: "INR",
        durationDays: 30,
        description: "Agency tier access for 30 days — everything in Pro plus multi-brand & studio workflows.",
    },
    "agency:yearly": {
        plan: "agency",
        billingCycle: "yearly",
        label: "BillMint Agency / Studio (Yearly)",
        displayPrice: "₹3,999",
        displaySuffix: "/yr",
        amountPaise: 399900,
        currency: "INR",
        durationDays: 365,
        description: "Agency tier access for 1 year — everything in Pro plus multi-brand & studio workflows.",
    },
    "founding_lifetime:one_time": {
        plan: "founding_lifetime",
        billingCycle: "one_time",
        label: "BillMint Founding Lifetime",
        displayPrice: "₹2,499",
        displaySuffix: " one-time",
        amountPaise: 249900,
        currency: "INR",
        durationDays: null,
        description: "Lifetime Pro tier access — one-time founding member payment.",
    },
};

export function resolvePlanOffer(
    plan: CheckoutPlanId,
    billingCycle?: BillingCycle | null
): PlanOffer {
    if (plan === "pro_monthly") return PLAN_OFFERS["pro_monthly:monthly"];
    if (plan === "pro_yearly") return PLAN_OFFERS["pro_yearly:yearly"];
    if (plan === "founding_lifetime") return PLAN_OFFERS["founding_lifetime:one_time"];
    // agency supports both monthly and yearly cycles
    if (billingCycle === "monthly") return PLAN_OFFERS["agency:monthly"];
    return PLAN_OFFERS["agency:yearly"];
}

export function formatInrFromPaise(amountPaise: number): string {
    const rupees = amountPaise / 100;
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    }).format(rupees);
}
