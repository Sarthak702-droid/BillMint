import {
    getPlanCapabilities,
    maskLicenseKey,
    normalizePlanId,
    resolvePlanTier,
    type PlanCapabilities,
    type PlanTier,
} from "@/lib/plans";
import { resolvePlanOffer, type BillingCycle } from "@/lib/pricing";
import { invalidateLicenseCache } from "@/lib/server/proLicense";
import {
    cancelRazorpaySubscription,
    createRazorpaySubscription,
    fetchRazorpayInvoice,
    fetchRazorpayPayment,
    fetchRazorpaySubscription,
    generateLicenseKeyForPlan,
    getFoundingLifetimeCap,
    getRazorpayConfig,
    getRazorpaySubscriptionPlanId,
    verifyRazorpaySubscriptionSignature,
    type RazorpaySubscriptionResponse,
} from "@/lib/server/razorpay";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

export type RecurringPlanId = "pro_monthly" | "pro_yearly" | "agency";
export type RecurringBillingCycle = "monthly" | "yearly";

export type FoundingLifetimeStatus = {
    cap: number;
    claimed: number;
    remaining: number;
    soldOut: boolean;
    available: boolean;
    configured: boolean;
    unavailable?: boolean;
};

type DbSubscriptionRow = {
    id: string;
    user_id: string;
    user_email: string | null;
    plan: string;
    billing_cycle: string;
    razorpay_plan_id: string;
    razorpay_subscription_id: string;
    idempotency_key: string;
    status: string;
    current_start: string | null;
    current_end: string | null;
    charge_at: string | null;
    paid_count: number;
    total_count: number;
    short_url: string | null;
    license_id: string | null;
    license_key: string | null;
    cancel_at_cycle_end: boolean;
    cancelled_at: string | null;
    created_at: string;
    updated_at: string;
};

function isMissingSchemaError(error: {
    code?: string;
    message?: string;
} | null | undefined): boolean {
    if (!error) return false;
    return (
        error.code === "42P01" ||
        error.code === "42883" ||
        error.code === "PGRST205" ||
        error.code === "PGRST202"
    );
}

function unixSecondsToIso(sec: number | null | undefined): string | null {
    if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) {
        return null;
    }
    return new Date(sec * 1000).toISOString();
}

function computeNextExpiry(
    cycle: RecurringBillingCycle,
    rzpSub?: RazorpaySubscriptionResponse | null
): string | null {
    const endFromRzp = unixSecondsToIso(rzpSub?.current_end);
    if (endFromRzp && new Date(endFromRzp).getTime() > Date.now()) {
        return endFromRzp;
    }
    // Only synthesize a cycle window when Razorpay confirms active/paid status without current_end.
    if (rzpSub?.status === "active" && (rzpSub.paid_count ?? 0) >= 1 && !endFromRzp) {
        const days = cycle === "yearly" ? 365 : 30;
        return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    }
    return null;
}

/**
 * Returns live Founding Lifetime (₹2,499) seat availability.
 * Enforces cap of 50–100 (default 100, overridable via `FOUNDING_LIFETIME_CAP`).
 */
export async function getFoundingLifetimeStatus(): Promise<FoundingLifetimeStatus> {
    const cap = getFoundingLifetimeCap();
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            cap,
            claimed: 0,
            remaining: cap,
            soldOut: false,
            available: true,
            configured: false,
        };
    }

    let claimed = 0;
    const rpcRes = await supabase.rpc("count_founding_lifetime_seats");
    if (!rpcRes.error && typeof rpcRes.data === "number") {
        claimed = Math.max(0, Math.floor(rpcRes.data));
    } else if (rpcRes.error && isMissingSchemaError(rpcRes.error)) {
        // Fallback count before migration 0014 is applied
        const { count } = await supabase
            .from("pro_licenses")
            .select("id", { count: "exact", head: true })
            .eq("plan", "founding_lifetime")
            .in("status", ["active", "revoked"]);
        claimed = count ?? 0;
    } else if (rpcRes.error) {
        console.warn(
            "[billmint:founding] seat counter failed:",
            rpcRes.error.message
        );
        return {
            cap,
            claimed: cap,
            remaining: 0,
            soldOut: true,
            available: false,
            configured: true,
            unavailable: true,
        };
    }

    const remaining = Math.max(0, cap - claimed);
    return {
        cap,
        claimed,
        remaining,
        soldOut: remaining === 0,
        available: remaining > 0,
        configured: true,
    };
}

export type CreateSubscriptionOutcome =
    | {
          ok: true;
          replayed: boolean;
          subscription: {
              id: string;
              razorpaySubscriptionId: string;
              plan: RecurringPlanId;
              billingCycle: RecurringBillingCycle;
              status: string;
              shortUrl: string | null;
          };
          checkout: {
              keyId: string;
              mode: "test" | "live";
              razorpaySubscriptionId: string;
              planLabel: string;
              description: string;
              amountPaise: number;
              currency: "INR";
          };
      }
    | {
          ok: false;
          status: number;
          code?: string;
          error: string;
      };

export async function createOrReplayRazorpaySubscription(params: {
    userId: string;
    userEmail: string | null;
    userName: string | null;
    plan: RecurringPlanId;
    billingCycle: RecurringBillingCycle;
    idempotencyKey: string;
}): Promise<CreateSubscriptionOutcome> {
    const config = getRazorpayConfig();
    if (!config.isConfigured || !config.keyId) {
        return {
            ok: false,
            status: 503,
            code: "razorpay_unconfigured",
            error: "Online payments are not configured on this server yet.",
        };
    }

    const razorpayPlanId = getRazorpaySubscriptionPlanId(
        params.plan,
        params.billingCycle
    );
    if (!razorpayPlanId) {
        return {
            ok: false,
            status: 501,
            code: "subscriptions_not_configured",
            error: "Recurring UPI AutoPay plans are not configured on this server yet.",
        };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            status: 503,
            code: "db_unconfigured",
            error: "Payment database is not configured on this server.",
        };
    }

    const offer = resolvePlanOffer(params.plan, params.billingCycle);

    // Check idempotent replay first
    const { data: existingData, error: existingErr } = await supabase
        .from("razorpay_subscriptions")
        .select("*")
        .eq("user_id", params.userId)
        .eq("idempotency_key", params.idempotencyKey)
        .maybeSingle();

    if (existingErr) {
        if (isMissingSchemaError(existingErr)) {
            return {
                ok: false,
                status: 501,
                code: "subscriptions_not_configured",
                error: "Apply migration 0014_production_paywall_and_subscriptions.sql to enable recurring subscriptions.",
            };
        }
        console.error(
            "[billmint:subscriptions] lookup failed:",
            existingErr.message
        );
        return {
            ok: false,
            status: 500,
            error: "Could not look up subscription state.",
        };
    }

    if (existingData) {
        const existing = existingData as DbSubscriptionRow;
        if (existing.status === "created" || existing.status === "authenticated") {
            return {
                ok: true,
                replayed: true,
                subscription: {
                    id: existing.id,
                    razorpaySubscriptionId: existing.razorpay_subscription_id,
                    plan: existing.plan as RecurringPlanId,
                    billingCycle: existing.billing_cycle as RecurringBillingCycle,
                    status: existing.status,
                    shortUrl: existing.short_url,
                },
                checkout: {
                    keyId: config.keyId,
                    mode: config.mode === "live" ? "live" : "test",
                    razorpaySubscriptionId: existing.razorpay_subscription_id,
                    planLabel: offer.label,
                    description: offer.description,
                    amountPaise: offer.amountPaise,
                    currency: "INR",
                },
            };
        }
        return {
            ok: false,
            status: 409,
            code: "subscription_already_used",
            error: `This subscription attempt is already in status "${existing.status}". Please start a new attempt.`,
        };
    }

    // Standard UPI AutoPay total count (10 years yearly, 60 months monthly)
    const totalCount = params.billingCycle === "yearly" ? 10 : 60;
    const rzpRes = await createRazorpaySubscription({
        planId: razorpayPlanId,
        totalCount,
        customerNotify: 1,
        notes: {
            billmintUserId: params.userId,
            plan: params.plan,
            billingCycle: params.billingCycle,
            email: params.userEmail ?? "",
        },
    });

    if (!rzpRes.ok) {
        return {
            ok: false,
            status: rzpRes.transient ? 502 : 400,
            code: rzpRes.code,
            error: rzpRes.message,
        };
    }

    const rzpSub = rzpRes.data;
    const { data: inserted, error: insertErr } = await supabase
        .from("razorpay_subscriptions")
        .insert({
            user_id: params.userId,
            user_email: params.userEmail?.trim().toLowerCase() || null,
            plan: params.plan,
            billing_cycle: params.billingCycle,
            razorpay_plan_id: razorpayPlanId,
            razorpay_subscription_id: rzpSub.id,
            idempotency_key: params.idempotencyKey,
            status: rzpSub.status,
            current_start: unixSecondsToIso(rzpSub.current_start),
            current_end: unixSecondsToIso(rzpSub.current_end),
            charge_at: unixSecondsToIso(rzpSub.charge_at),
            paid_count: rzpSub.paid_count ?? 0,
            total_count: rzpSub.total_count ?? totalCount,
            short_url: rzpSub.short_url ?? null,
        })
        .select("*")
        .single();

    if (insertErr || !inserted) {
        console.error(
            "[billmint:subscriptions] insert failed:",
            insertErr?.message
        );
        return {
            ok: false,
            status: 500,
            error: "Could not save subscription record.",
        };
    }

    const row = inserted as DbSubscriptionRow;
    return {
        ok: true,
        replayed: false,
        subscription: {
            id: row.id,
            razorpaySubscriptionId: row.razorpay_subscription_id,
            plan: params.plan,
            billingCycle: params.billingCycle,
            status: row.status,
            shortUrl: row.short_url,
        },
        checkout: {
            keyId: config.keyId,
            mode: config.mode === "live" ? "live" : "test",
            razorpaySubscriptionId: row.razorpay_subscription_id,
            planLabel: offer.label,
            description: `${offer.description} (UPI AutoPay recurring)`,
            amountPaise: offer.amountPaise,
            currency: "INR",
        },
    };
}

/**
 * Provisions or extends a `pro_licenses` row when a Razorpay Subscription
 * is verified or charged via webhook.
 */
async function provisionLicenseForSubscription(
    row: DbSubscriptionRow,
    rzpSub: RazorpaySubscriptionResponse | null
): Promise<
    | {
          ok: true;
          licenseId: string | null;
          licenseKey: string | null;
          expiresAt: string;
      }
    | { ok: false; status: number; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: false, status: 503, error: "Database unconfigured." };
    }

    // Never provision a license for an account that has been erased (DPDP Rule 11).
    const { data: erasedRow, error: erasedErr } = await supabase
        .from("erased_workspace_ids")
        .select("workspace_owner_id")
        .eq("workspace_owner_id", row.user_id)
        .maybeSingle();
    if (erasedErr && !isMissingSchemaError(erasedErr)) {
        return { ok: false, status: 500, error: erasedErr.message };
    }
    if (erasedRow) {
        return {
            ok: false,
            status: 409,
            error: "This account has been erased and cannot be provisioned.",
        };
    }

    const plan = normalizePlanId(row.plan) as RecurringPlanId;
    const cycle = (row.billing_cycle as RecurringBillingCycle) || "yearly";
    const expiresAt = computeNextExpiry(cycle, rzpSub);
    if (!expiresAt) {
        return {
            ok: false,
            status: 409,
            error: "Subscription has no active future billing period to provision.",
        };
    }

    let licenseId = row.license_id;
    let licenseKey = row.license_key;

    if (licenseId) {
        // Do not silently resurrect an immediately revoked/cancelled subscription license.
        const { data: existingLic, error: licReadErr } = await supabase
            .from("pro_licenses")
            .select("status, cancel_at_period_end")
            .eq("id", licenseId)
            .maybeSingle();
        if (licReadErr) {
            return { ok: false, status: 500, error: licReadErr.message };
        }
        if (existingLic?.status === "revoked") {
            return {
                ok: false,
                status: 409,
                error: "This subscription license was revoked. Please start a new subscription.",
            };
        }

        const { error: updateErr } = await supabase
            .from("pro_licenses")
            .update({
                status: "active",
                plan,
                expires_at: expiresAt,
                cancel_at_period_end: Boolean(
                    existingLic?.cancel_at_period_end || row.cancel_at_cycle_end
                ),
                notes: `Razorpay subscription ${row.razorpay_subscription_id} (paid_count=${rzpSub?.paid_count ?? row.paid_count})`,
            })
            .eq("id", licenseId);
        if (updateErr) {
            return { ok: false, status: 500, error: updateErr.message };
        }
        if (licenseKey) invalidateLicenseCache(licenseKey);
    } else {
        let created: { id: string; license_key: string } | null = null;
        let lastErr: string | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            const candidateKey = generateLicenseKeyForPlan(plan);
            const { data: ins, error: createErr } = await supabase
                .from("pro_licenses")
                .insert({
                    license_key: candidateKey,
                    plan,
                    status: "active",
                    email: row.user_email,
                    user_id: row.user_id,
                    user_email: row.user_email,
                    expires_at: expiresAt,
                    notes: `Razorpay subscription ${row.razorpay_subscription_id}`,
                })
                .select("id, license_key")
                .single();

            if (!createErr && ins) {
                created = {
                    id: ins.id as string,
                    license_key: ins.license_key as string,
                };
                break;
            }
            if (createErr?.code === "23505" && attempt < 2) {
                lastErr = createErr.message;
                continue;
            }
            lastErr = createErr?.message ?? "Could not issue license.";
            break;
        }

        if (!created) {
            return {
                ok: false,
                status: 500,
                error: lastErr ?? "Could not issue license.",
            };
        }
        licenseId = created.id;
        licenseKey = created.license_key;

        // Atomic compare-and-swap so concurrent verify + webhook never leave two active licenses.
        const { data: linked, error: linkErr } = await supabase
            .from("razorpay_subscriptions")
            .update({
                license_id: licenseId,
                license_key: licenseKey,
                status: rzpSub?.status ?? "active",
                current_start: unixSecondsToIso(rzpSub?.current_start) ?? row.current_start,
                current_end: expiresAt,
                charge_at: unixSecondsToIso(rzpSub?.charge_at) ?? row.charge_at,
                paid_count: rzpSub?.paid_count ?? row.paid_count,
                updated_at: new Date().toISOString(),
            })
            .eq("id", row.id)
            .is("license_id", null)
            .select("license_id, license_key")
            .maybeSingle();

        if (!linked) {
            await supabase.from("pro_licenses").delete().eq("id", licenseId);
            if (linkErr) {
                return { ok: false, status: 500, error: linkErr.message };
            }
            const { data: winner, error: winnerErr } = await supabase
                .from("razorpay_subscriptions")
                .select("license_id, license_key")
                .eq("id", row.id)
                .maybeSingle();
            if (winnerErr || !winner?.license_id) {
                return {
                    ok: false,
                    status: 500,
                    error: winnerErr?.message ?? "Could not link license to subscription.",
                };
            }
            licenseId = winner.license_id as string;
            licenseKey = (winner.license_key as string | null) ?? null;
            if (licenseKey) invalidateLicenseCache(licenseKey);
        } else {
            invalidateLicenseCache(licenseKey);
        }
        return { ok: true, licenseId, licenseKey, expiresAt };
    }

    const { error: subUpdateErr } = await supabase
        .from("razorpay_subscriptions")
        .update({
            license_id: licenseId,
            license_key: licenseKey,
            status: rzpSub?.status ?? "active",
            current_start: unixSecondsToIso(rzpSub?.current_start) ?? row.current_start,
            current_end: expiresAt,
            charge_at: unixSecondsToIso(rzpSub?.charge_at) ?? row.charge_at,
            paid_count: rzpSub?.paid_count ?? row.paid_count,
            updated_at: new Date().toISOString(),
        })
        .eq("id", row.id);
    if (subUpdateErr) {
        return { ok: false, status: 500, error: subUpdateErr.message };
    }

    return { ok: true, licenseId, licenseKey, expiresAt };
}

export async function verifyAndActivateRazorpaySubscription(params: {
    userId: string;
    userEmail: string | null;
    razorpaySubscriptionId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
}): Promise<
    | {
          ok: true;
          status: "paid";
          plan: RecurringPlanId;
          tier: PlanTier;
          billingCycle: BillingCycle;
          capabilities: PlanCapabilities;
          licenseKeyMasked: string | null;
          expiresAt: string;
          boundEmail: string | null;
          razorpaySubscriptionId: string;
          razorpayPaymentId: string;
      }
    | { ok: false; status: number; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            status: 503,
            error: "Payment database is not configured on this server.",
        };
    }

    const { data: subData, error: subErr } = await supabase
        .from("razorpay_subscriptions")
        .select("*")
        .eq("razorpay_subscription_id", params.razorpaySubscriptionId)
        .maybeSingle();

    if (subErr || !subData) {
        return {
            ok: false,
            status: subErr ? 500 : 404,
            error: subErr ? "Could not look up subscription." : "Subscription not found.",
        };
    }

    const row = subData as DbSubscriptionRow;
    if (row.user_id !== params.userId) {
        return {
            ok: false,
            status: 403,
            error: "This subscription belongs to a different BillMint account.",
        };
    }

    const validSig = verifyRazorpaySubscriptionSignature({
        subscriptionId: params.razorpaySubscriptionId,
        paymentId: params.razorpayPaymentId,
        signature: params.razorpaySignature,
    });
    if (!validSig) {
        return {
            ok: false,
            status: 400,
            error: "Invalid Razorpay subscription signature.",
        };
    }

    if (row.status === "cancelled" || row.status === "expired") {
        return {
            ok: false,
            status: 409,
            error: "This subscription is no longer active.",
        };
    }

    // Confirm live status, plan, and captured payment directly with Razorpay API.
    const rzpRes = await fetchRazorpaySubscription(params.razorpaySubscriptionId);
    if (!rzpRes.ok) {
        return {
            ok: false,
            status: rzpRes.transient ? 502 : 400,
            error: rzpRes.message,
        };
    }

    if (rzpRes.data.plan_id !== row.razorpay_plan_id) {
        return {
            ok: false,
            status: 400,
            error: "Subscription plan mismatch.",
        };
    }
    if (rzpRes.data.status !== "active" || (rzpRes.data.paid_count ?? 0) < 1) {
        return {
            ok: false,
            status: 409,
            error: `Subscription payment is not active yet (status: ${rzpRes.data.status}).`,
        };
    }

    const plan = normalizePlanId(row.plan) as RecurringPlanId;
    const expectedOffer = resolvePlanOffer(
        plan,
        row.billing_cycle as RecurringBillingCycle
    );
    if (!expectedOffer) {
        return { ok: false, status: 400, error: "Invalid subscription plan." };
    }

    // Reject payment IDs already consumed by a one-time order.
    const { data: existingOrder, error: orderCheckErr } = await supabase
        .from("payment_orders")
        .select("id")
        .eq("razorpay_payment_id", params.razorpayPaymentId)
        .maybeSingle();
    if (orderCheckErr && !isMissingSchemaError(orderCheckErr)) {
        return { ok: false, status: 500, error: "Could not verify payment uniqueness." };
    }
    if (existingOrder) {
        return {
            ok: false,
            status: 409,
            error: "This payment ID has already been used for another order.",
        };
    }

    const payRes = await fetchRazorpayPayment(params.razorpayPaymentId);
    if (!payRes.ok) {
        return {
            ok: false,
            status: payRes.transient ? 502 : 400,
            error: payRes.message,
        };
    }
    if (
        payRes.data.status !== "captured" ||
        payRes.data.currency !== "INR" ||
        Number(payRes.data.amount) !== expectedOffer.amountPaise
    ) {
        return {
            ok: false,
            status: 402,
            error: "Subscription payment has not been captured for the expected plan amount.",
        };
    }

    // Bind the captured payment strictly to THIS subscription via its Razorpay invoice.
    const invoiceId = payRes.data.invoice_id?.trim() || null;
    if (!invoiceId) {
        return {
            ok: false,
            status: 400,
            error: "Payment is not linked to a Razorpay subscription invoice.",
        };
    }
    const invRes = await fetchRazorpayInvoice(invoiceId);
    if (!invRes.ok) {
        return {
            ok: false,
            status: invRes.transient ? 502 : 400,
            error: invRes.message,
        };
    }
    if (invRes.data.subscription_id !== params.razorpaySubscriptionId) {
        return {
            ok: false,
            status: 400,
            error: "Payment invoice does not belong to this subscription.",
        };
    }
    if (
        invRes.data.payment_id &&
        invRes.data.payment_id !== params.razorpayPaymentId
    ) {
        return {
            ok: false,
            status: 400,
            error: "Payment ID does not match the subscription invoice.",
        };
    }

    const provisioned = await provisionLicenseForSubscription(row, rzpRes.data);
    if (!provisioned.ok) {
        return provisioned;
    }
    const tier = resolvePlanTier(plan);
    return {
        ok: true,
        status: "paid",
        plan,
        tier,
        billingCycle: row.billing_cycle as BillingCycle,
        capabilities: getPlanCapabilities(tier),
        licenseKeyMasked: maskLicenseKey(provisioned.licenseKey),
        expiresAt: provisioned.expiresAt,
        boundEmail: row.user_email ?? params.userEmail,
        razorpaySubscriptionId: params.razorpaySubscriptionId,
        razorpayPaymentId: params.razorpayPaymentId,
    };
}

/**
 * Handles incoming Razorpay subscription lifecycle webhooks
 * (`subscription.activated`, `subscription.charged`, `subscription.pending`,
 * `subscription.halted`, `subscription.cancelled`, `subscription.completed`,
 * `subscription.expired`).
 */
export async function handleRazorpaySubscriptionWebhook(params: {
    eventType: string;
    subscriptionEntity: RazorpaySubscriptionResponse | undefined;
}): Promise<{ handled: boolean; status: "processed" | "ignored" | "failed"; note?: string }> {
    const sub = params.subscriptionEntity;
    if (!params.eventType.startsWith("subscription.")) {
        return { handled: false, status: "ignored" };
    }
    if (!sub?.id) {
        return { handled: true, status: "ignored", note: "Missing subscription entity id" };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { handled: true, status: "failed", note: "Supabase unconfigured" };
    }

    const { data: rowData, error: lookupErr } = await supabase
        .from("razorpay_subscriptions")
        .select("*")
        .eq("razorpay_subscription_id", sub.id)
        .maybeSingle();

    if (lookupErr) {
        return { handled: true, status: "failed", note: lookupErr.message };
    }
    if (!rowData) {
        return { handled: true, status: "ignored", note: "Unknown subscription id" };
    }

    const row = rowData as DbSubscriptionRow;

    if (
        params.eventType === "subscription.activated" ||
        params.eventType === "subscription.charged"
    ) {
        if (!sub.plan_id || sub.plan_id !== row.razorpay_plan_id) {
            return { handled: true, status: "ignored", note: "Plan ID missing or mismatch" };
        }
        if (sub.status !== "active" || (sub.paid_count ?? 0) < 1) {
            return { handled: true, status: "ignored", note: `Subscription status ${sub.status} not yet active/paid` };
        }
        if (row.status === "cancelled" || row.status === "expired") {
            return { handled: true, status: "ignored", note: "Local subscription already cancelled/expired" };
        }
        if (
            params.eventType === "subscription.charged" &&
            row.cancel_at_cycle_end &&
            (sub.paid_count ?? 0) <= row.paid_count
        ) {
            return { handled: true, status: "ignored", note: "Local subscription scheduled to cancel at cycle end (no new paid cycle)" };
        }
        const res = await provisionLicenseForSubscription(row, sub);
        if (!res.ok) {
            return { handled: true, status: "failed", note: res.error };
        }
        return { handled: true, status: "processed" };
    }

    if (
        params.eventType === "subscription.cancelled" ||
        params.eventType === "subscription.completed" ||
        params.eventType === "subscription.expired"
    ) {
        const nextStatus =
            params.eventType === "subscription.cancelled"
                ? "cancelled"
                : params.eventType === "subscription.expired"
                  ? "expired"
                  : "completed";
        const nowIso = new Date().toISOString();
        const { error: subErr } = await supabase
            .from("razorpay_subscriptions")
            .update({
                status: nextStatus,
                cancel_at_cycle_end: true,
                cancelled_at: nowIso,
                updated_at: nowIso,
            })
            .eq("id", row.id);
        if (subErr) {
            return { handled: true, status: "failed", note: subErr.message };
        }
        if (row.license_id) {
            const { error: licErr } = await supabase
                .from("pro_licenses")
                .update({
                    cancel_at_period_end: true,
                    cancelled_at: nowIso,
                })
                .eq("id", row.license_id);
            if (licErr) {
                return { handled: true, status: "failed", note: licErr.message };
            }
            if (row.license_key) invalidateLicenseCache(row.license_key);
        }
        return { handled: true, status: "processed" };
    }

    if (params.eventType === "subscription.pending" || params.eventType === "subscription.halted") {
        const { error: subErr } = await supabase
            .from("razorpay_subscriptions")
            .update({
                status: params.eventType === "subscription.halted" ? "halted" : "pending",
                updated_at: new Date().toISOString(),
            })
            .eq("id", row.id);
        if (subErr) {
            return { handled: true, status: "failed", note: subErr.message };
        }
        return { handled: true, status: "processed" };
    }

    return { handled: true, status: "ignored", note: `Unhandled ${params.eventType}` };
}

/**
 * Checks whether the user has a currently active (pending period-end cancel)
 * license linked to a Razorpay recurring AutoPay mandate that has already been
 * cancelled or scheduled to cancel at cycle end. Razorpay does not allow
 * un-cancelling a cancelled subscription via API.
 */
export async function hasCancelledRecurringMandateForUser(
    userId: string
): Promise<{ hasCancelled: boolean; lookupError?: boolean }> {
    const supabase = getSupabaseAdmin();
    if (!supabase) return { hasCancelled: false };

    // Query active cancelling licenses first so historical subscription volume never hides the current mandate.
    const { data: activeCancellingLics, error: licErr } = await supabase
        .from("pro_licenses")
        .select("id")
        .eq("user_id", userId)
        .eq("status", "active")
        .eq("cancel_at_period_end", true)
        .gt("expires_at", new Date().toISOString())
        .limit(20);

    if (licErr) {
        if (isMissingSchemaError(licErr)) return { hasCancelled: false };
        console.warn(
            "[billmint:subscriptions] resume license lookup error:",
            licErr.message
        );
        return { hasCancelled: false, lookupError: true };
    }

    const licenseIds = (activeCancellingLics ?? [])
        .map((r) => (r as { id: string }).id)
        .filter(Boolean);
    if (licenseIds.length === 0) return { hasCancelled: false };

    const { data: cancelledSubs, error } = await supabase
        .from("razorpay_subscriptions")
        .select("id")
        .eq("user_id", userId)
        .in("license_id", licenseIds)
        .or("cancel_at_cycle_end.eq.true,status.in.(cancelled,completed,expired)")
        .limit(1);

    if (error) {
        if (isMissingSchemaError(error)) return { hasCancelled: false };
        console.warn(
            "[billmint:subscriptions] resume mandate lookup error:",
            error.message
        );
        return { hasCancelled: false, lookupError: true };
    }

    return { hasCancelled: Boolean(cancelledSubs && cancelledSubs.length > 0) };
}

/**
 * Cancels any active/authenticated/pending Razorpay recurring mandates owned by
 * a user so UPI AutoPay / eMandates stop billing after self-serve cancellation.
 */
export async function cancelRazorpaySubscriptionsForUser(params: {
    userId: string;
    cancelAtCycleEnd: boolean;
}): Promise<{ cancelledIds: string[]; errors: Array<{ id: string; error: string }> }> {
    const supabase = getSupabaseAdmin();
    if (!supabase) return { cancelledIds: [], errors: [] };

    const { data, error } = await supabase
        .from("razorpay_subscriptions")
        .select("id, razorpay_subscription_id, status")
        .eq("user_id", params.userId)
        .in("status", ["created", "authenticated", "active", "pending", "halted"]);

    if (error || !data?.length) {
        if (error && !isMissingSchemaError(error)) {
            console.warn("[billmint:subscriptions] cancel lookup error:", error.message);
            return { cancelledIds: [], errors: [{ id: "lookup", error: error.message }] };
        }
        return { cancelledIds: [], errors: [] };
    }

    const cancelledIds: string[] = [];
    const errors: Array<{ id: string; error: string }> = [];
    const nowIso = new Date().toISOString();

    for (const sub of data as Array<{ id: string; razorpay_subscription_id: string; status: string }>) {
        // Razorpay only permits cancel_at_cycle_end for started mandates; cancel `created`/`authenticated` immediately.
        const effectiveCycleEnd =
            sub.status === "created" || sub.status === "authenticated"
                ? false
                : params.cancelAtCycleEnd;

        const rzpRes = await cancelRazorpaySubscription(
            sub.razorpay_subscription_id,
            effectiveCycleEnd
        );

        const alreadyCancelled =
            !rzpRes.ok &&
            rzpRes.status === 400 &&
            /(already\s+(cancelled|completed|ended|expired)|not\s+cancellable\s+in\s+(cancelled|completed|ended|expired))/i.test(rzpRes.message);

        if (!rzpRes.ok && !alreadyCancelled) {
            console.error(
                "[billmint:subscriptions] Razorpay cancel failed:",
                sub.razorpay_subscription_id,
                rzpRes.message
            );
            errors.push({ id: sub.razorpay_subscription_id, error: rzpRes.message });
            continue;
        }
        const nextStatus = alreadyCancelled
            ? "cancelled"
            : effectiveCycleEnd
              ? rzpRes.ok
                  ? rzpRes.data.status || sub.status
                  : sub.status
              : "cancelled";

        const { error: updErr } = await supabase
            .from("razorpay_subscriptions")
            .update({
                status: nextStatus,
                cancel_at_cycle_end: effectiveCycleEnd,
                cancelled_at: nowIso,
                updated_at: nowIso,
            })
            .eq("id", sub.id);
        if (updErr) {
            console.warn("[billmint:subscriptions] local cancel update failed:", updErr.message);
            errors.push({
                id: sub.razorpay_subscription_id,
                error: `Cancelled at Razorpay, but local update failed: ${updErr.message}`,
            });
            continue;
        }
        cancelledIds.push(sub.razorpay_subscription_id);
    }

    return { cancelledIds, errors };
}
