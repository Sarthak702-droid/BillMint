import crypto from "node:crypto";

import {
    getPlanCapabilities,
    maskLicenseKey,
    normalizePlanId,
    resolvePlanTier,
    type PlanCapabilities,
    type PlanTier,
    type ProPlanId,
} from "@/lib/plans";
import {
    resolvePlanOffer,
    type BillingCycle,
    type CheckoutPlanId,
} from "@/lib/pricing";
import { hashIdempotencyPayload } from "@/lib/server/idempotency";
import { invalidateLicenseCache } from "@/lib/server/proLicense";
import {
    buildShortReceipt,
    captureRazorpayPayment,
    createRazorpayOrder,
    fetchRazorpayOrderPayments,
    fetchRazorpayPayment,
    generateLicenseKeyForPlan,
    getFoundingLifetimeCap,
    getRazorpayConfig,
    verifyRazorpayPaymentSignature,
} from "@/lib/server/razorpay";
import { handleRazorpaySubscriptionWebhook } from "@/lib/server/subscriptionStore";
import type { RazorpaySubscriptionResponse } from "@/lib/server/razorpay";
import { emitSecurityAlert } from "@/lib/server/securityAlert";
import { getFoundingLifetimeStatus } from "@/lib/server/subscriptionStore";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

const ORDER_TTL_MS = 30 * 60_000; // 30 minutes
const STALE_CREATING_MS = 60_000; // 1 minute

export type PaymentOrderStatus =
    | "creating"
    | "created"
    | "paid"
    | "failed"
    | "refunded";

export type PublicPaymentOrder = {
    id: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    plan: CheckoutPlanId;
    billingCycle: BillingCycle;
    amountPaise: number;
    currency: "INR";
    status: PaymentOrderStatus;
    receipt: string;
    licenseKeyMasked: string | null;
    failureCode: string | null;
    failureReason: string | null;
    paidAt: string | null;
    refundedAt: string | null;
    createdAt: string;
    updatedAt: string;
};

type DbOrderRow = {
    id: string;
    user_id: string;
    user_email: string | null;
    plan: string;
    billing_cycle: string;
    amount_paise: number;
    currency: string;
    duration_days: number | null;
    idempotency_key: string;
    request_fingerprint: string;
    receipt: string;
    razorpay_order_id: string | null;
    razorpay_payment_id: string | null;
    razorpay_signature: string | null;
    status: PaymentOrderStatus;
    license_id: string | null;
    license_key: string | null;
    failure_code: string | null;
    failure_reason: string | null;
    expires_at: string | null;
    paid_at: string | null;
    refunded_at: string | null;
    created_at: string;
    updated_at: string;
};

function isMissingPaymentsSchemaError(error: {
    code?: string;
    message?: string;
}): boolean {
    if (error.code === "23505") return false;
    return (
        error.code === "42P01" ||
        error.code === "42883" ||
        error.code === "PGRST205" ||
        error.code === "PGRST202"
    );
}

function mapPublicOrder(row: DbOrderRow): PublicPaymentOrder {
    return {
        id: row.id,
        razorpayOrderId: row.razorpay_order_id,
        razorpayPaymentId: row.razorpay_payment_id,
        plan: normalizePlanId(row.plan) as CheckoutPlanId,
        billingCycle: row.billing_cycle as BillingCycle,
        amountPaise: Number(row.amount_paise),
        currency: "INR",
        status: row.status,
        receipt: row.receipt,
        licenseKeyMasked: maskLicenseKey(row.license_key),
        failureCode: row.failure_code,
        failureReason: row.failure_reason,
        paidAt: row.paid_at,
        refundedAt: row.refunded_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

export type CreateOrderOutcome =
    | {
          ok: true;
          replayed: boolean;
          order: PublicPaymentOrder;
          checkout: {
              keyId: string;
              mode: "test" | "live";
              amountPaise: number;
              currency: "INR";
              razorpayOrderId: string;
              planLabel: string;
              description: string;
          };
      }
    | {
          ok: false;
          status: number;
          code?: string;
          error: string;
          retryAfterSeconds?: number;
      };

export async function createOrReplayPaymentOrder(params: {
    userId: string;
    userEmail: string | null;
    userName: string | null;
    plan: CheckoutPlanId;
    billingCycle?: BillingCycle | null;
    idempotencyKey: string;
}): Promise<CreateOrderOutcome> {
    const config = getRazorpayConfig();
    if (!config.isConfigured || !config.keyId) {
        return {
            ok: false,
            status: 503,
            error: "Online payments are not configured on this server yet.",
        };
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            status: 503,
            error: "Payment database is not configured on this server.",
        };
    }

    const offer = resolvePlanOffer(params.plan, params.billingCycle);
    const fingerprint = hashIdempotencyPayload({
        plan: offer.plan,
        billingCycle: offer.billingCycle,
        amountPaise: offer.amountPaise,
        currency: offer.currency,
    });

    const normalizedEmail = params.userEmail?.trim().toLowerCase() || null;

    // Step 1: Check for an existing row with this (user_id, idempotency_key).
    const { data: existingData, error: existingError } = await supabase
        .from("payment_orders")
        .select("*")
        .eq("user_id", params.userId)
        .eq("idempotency_key", params.idempotencyKey)
        .maybeSingle();

    if (existingError) {
        if (isMissingPaymentsSchemaError(existingError)) {
            return {
                ok: false,
                status: 503,
                error: "Payment tables are missing in Supabase. Apply migration 0005_payments_and_idempotency.sql.",
            };
        }
        console.error("[billmint:payments] order lookup failed:", existingError.message);
        return { ok: false, status: 500, error: "Could not load payment order state." };
    }

    const buildCheckoutResponse = (row: DbOrderRow, replayed: boolean): CreateOrderOutcome => {
        if (!row.razorpay_order_id) {
            return {
                ok: false,
                status: 409,
                retryAfterSeconds: 2,
                error: "Order creation is already in progress. Please retry in a moment.",
            };
        }
        return {
            ok: true,
            replayed,
            order: mapPublicOrder(row),
            checkout: {
                keyId: config.keyId!,
                mode: config.mode === "live" ? "live" : "test",
                amountPaise: offer.amountPaise,
                currency: offer.currency,
                razorpayOrderId: row.razorpay_order_id,
                planLabel: offer.label,
                description: offer.description,
            },
        };
    };

    if (existingData) {
        const existing = existingData as DbOrderRow;
        if (existing.request_fingerprint !== fingerprint) {
            return {
                ok: false,
                status: 422,
                error: "This Idempotency-Key was already used for a different plan or billing cycle.",
            };
        }
        if (existing.status === "paid") {
            return {
                ok: false,
                status: 409,
                error: "This order has already been paid. Refreshing your plan status.",
            };
        }
        if (existing.status === "created" && existing.razorpay_order_id) {
            return buildCheckoutResponse(existing, true);
        }
        if (existing.status === "creating") {
            const ageMs = Date.now() - new Date(existing.updated_at).getTime();
            if (ageMs < STALE_CREATING_MS) {
                return {
                    ok: false,
                    status: 409,
                    retryAfterSeconds: 2,
                    error: "Order creation is already in progress. Please retry shortly.",
                };
            }
            // Stale creating row from a crashed request — retry Razorpay order creation below.
            const { data: claimed } = await supabase
                .from("payment_orders")
                .update({ updated_at: new Date().toISOString() })
                .eq("id", existing.id)
                .eq("status", "creating")
                .eq("updated_at", existing.updated_at)
                .select("*")
                .maybeSingle();

            if (!claimed) {
                return {
                    ok: false,
                    status: 409,
                    retryAfterSeconds: 2,
                    error: "Order creation is already in progress. Please retry shortly.",
                };
            }
            return finalizeRazorpayOrderCreation(
                claimed as DbOrderRow,
                offer,
                normalizedEmail,
                config
            );
        }
        if (existing.status === "failed") {
            return {
                ok: false,
                status: 409,
                error: "The previous attempt for this idempotency key failed. Please start a new payment attempt.",
            };
        }
        return {
            ok: false,
            status: 409,
            error: "Order cannot be retried with this idempotency key.",
        };
    }

    // Step 1.5 & 2: Atomically enforce Founding Lifetime cap (including pending reservations)
    // under a Postgres advisory lock when migration 0017 is applied; otherwise fall back safely.
    const receipt = buildShortReceipt(`${params.userId}:${params.idempotencyKey}`);
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + ORDER_TTL_MS).toISOString();
    let inserted: unknown = null;
    let insertError: { code?: string; message?: string } | null = null;

    if (offer.plan === "founding_lifetime") {
        const cap = getFoundingLifetimeCap();
        const rpcRes = await supabase.rpc("reserve_founding_lifetime_order", {
            p_user_id: params.userId,
            p_user_email: normalizedEmail,
            p_billing_cycle: offer.billingCycle,
            p_amount_paise: offer.amountPaise,
            p_currency: offer.currency,
            p_duration_days: offer.durationDays,
            p_idempotency_key: params.idempotencyKey,
            p_request_fingerprint: fingerprint,
            p_receipt: receipt,
            p_metadata: {
                userName: params.userName ?? undefined,
            },
            p_expires_at: expiresIso,
            p_cap: cap,
        });

        if (!rpcRes.error) {
            const row = (Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data) as
                | { result_status?: string; order_row?: unknown }
                | undefined;
            if (!row || row.result_status === "sold_out") {
                return {
                    ok: false,
                    status: 409,
                    code: "founding_sold_out",
                    error: `All ${cap} Founding Lifetime seats have been claimed. Choose Pro Yearly (₹1,499/yr — save 37%) instead.`,
                };
            }
            inserted = row.order_row ?? null;
        } else if (rpcRes.error.code === "42883" || rpcRes.error.code === "PGRST202") {
            const founding = await getFoundingLifetimeStatus();
            if (founding.unavailable) {
                return {
                    ok: false,
                    status: 503,
                    error: "Could not verify Founding Lifetime seat availability. Please retry in a moment.",
                };
            }
            if (founding.soldOut) {
                return {
                    ok: false,
                    status: 409,
                    code: "founding_sold_out",
                    error: `All ${founding.cap} Founding Lifetime seats have been claimed. Choose Pro Yearly (₹1,499/yr — save 37%) instead.`,
                };
            }
        } else {
            insertError = rpcRes.error;
        }
    }

    if (!inserted && !insertError) {
        const res = await supabase
            .from("payment_orders")
            .insert({
                user_id: params.userId,
                user_email: normalizedEmail,
                plan: offer.plan,
                billing_cycle: offer.billingCycle,
                amount_paise: offer.amountPaise,
                currency: offer.currency,
                duration_days: offer.durationDays,
                idempotency_key: params.idempotencyKey,
                request_fingerprint: fingerprint,
                receipt,
                status: "creating",
                metadata: {
                    userName: params.userName ?? undefined,
                },
                expires_at: expiresIso,
                created_at: nowIso,
                updated_at: nowIso,
            })
            .select("*")
            .single();
        inserted = res.data;
        insertError = res.error;
    }

    if (insertError) {
        if (isMissingPaymentsSchemaError(insertError)) {
            return {
                ok: false,
                status: 503,
                error: "Payment tables are missing in Supabase. Apply migration 0005_payments_and_idempotency.sql.",
            };
        }
        if (insertError.code === "23505") {
            // Concurrent duplicate hit right before insert — re-read and replay.
            const { data: raceRow } = await supabase
                .from("payment_orders")
                .select("*")
                .eq("user_id", params.userId)
                .eq("idempotency_key", params.idempotencyKey)
                .maybeSingle();
            if (raceRow) {
                const row = raceRow as DbOrderRow;
                if (row.request_fingerprint !== fingerprint) {
                    return {
                        ok: false,
                        status: 422,
                        error: "This Idempotency-Key was already used for a different plan or billing cycle.",
                    };
                }
                if (row.status === "created" && row.razorpay_order_id) {
                    return buildCheckoutResponse(row, true);
                }
                return {
                    ok: false,
                    status: 409,
                    retryAfterSeconds: 2,
                    error: "Order creation is already in progress. Please retry in a moment.",
                };
            }
        }
        console.error("[billmint:payments] order reserve failed:", insertError.message);
        return { ok: false, status: 500, error: "Could not initialize payment order." };
    }

    return finalizeRazorpayOrderCreation(
        inserted as DbOrderRow,
        offer,
        normalizedEmail,
        config
    );
}

async function finalizeRazorpayOrderCreation(
    reserved: DbOrderRow,
    offer: ReturnType<typeof resolvePlanOffer>,
    normalizedEmail: string | null,
    config: ReturnType<typeof getRazorpayConfig>
): Promise<CreateOrderOutcome> {
    const supabase = getSupabaseAdmin()!;

    const rzpResult = await createRazorpayOrder({
        amountPaise: offer.amountPaise,
        currency: offer.currency,
        receipt: reserved.receipt,
        notes: {
            billmint_order_id: reserved.id,
            user_id: reserved.user_id,
            plan: offer.plan,
            billing_cycle: offer.billingCycle,
            ...(normalizedEmail ? { email: normalizedEmail } : {}),
        },
    });

    if (!rzpResult.ok) {
        if (rzpResult.transient) {
            // Remove the 'creating' reservation so the client can safely retry with the same Idempotency-Key.
            await supabase
                .from("payment_orders")
                .delete()
                .eq("id", reserved.id)
                .eq("status", "creating");
        } else {
            await supabase
                .from("payment_orders")
                .update({
                    status: "failed",
                    failure_code: rzpResult.code,
                    failure_reason: rzpResult.message,
                    updated_at: new Date().toISOString(),
                })
                .eq("id", reserved.id);
        }
        return {
            ok: false,
            status: rzpResult.transient ? 502 : 400,
            error: rzpResult.message,
        };
    }

    const { data: updated, error: updateError } = await supabase
        .from("payment_orders")
        .update({
            razorpay_order_id: rzpResult.data.id,
            status: "created",
            updated_at: new Date().toISOString(),
        })
        .eq("id", reserved.id)
        .select("*")
        .single();

    if (updateError || !updated) {
        console.error(
            "[billmint:payments] failed to persist razorpay_order_id:",
            updateError?.message
        );
        return {
            ok: false,
            status: 500,
            error: "Order created with gateway but failed to save locally. Please contact support.",
        };
    }

    const finalRow = updated as DbOrderRow;
    return {
        ok: true,
        replayed: false,
        order: mapPublicOrder(finalRow),
        checkout: {
            keyId: config.keyId!,
            mode: config.mode === "live" ? "live" : "test",
            amountPaise: offer.amountPaise,
            currency: offer.currency,
            razorpayOrderId: rzpResult.data.id,
            planLabel: offer.label,
            description: offer.description,
        },
    };
}

export type FulfillOutcome =
    | {
          ok: true;
          alreadyFulfilled: boolean;
          status: "paid";
          orderId: string;
          razorpayOrderId: string;
          razorpayPaymentId: string;
          plan: ProPlanId;
          tier: PlanTier;
          billingCycle: BillingCycle;
          capabilities: PlanCapabilities;
          licenseKeyMasked: string | null;
          expiresAt: string | null;
          boundEmail: string | null;
      }
    | { ok: false; status: number; error: string };

type FulfillRpcRow = {
    result_status: string;
    order_id: string | null;
    user_id: string | null;
    plan: string | null;
    billing_cycle: string | null;
    license_id: string | null;
    license_key: string | null;
    license_expires_at: string | null;
    already_fulfilled: boolean;
};

async function runAtomicFulfillment(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string | null;
    verifiedAmountPaise: number;
    verifiedCurrency: string;
    plan: CheckoutPlanId;
    userEmail: string | null;
}): Promise<FulfillOutcome> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            status: 503,
            error: "Payment database is not configured on this server.",
        };
    }

    let lastCollision: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const candidateKey = generateLicenseKeyForPlan(params.plan);
        const { data, error } = await supabase.rpc("fulfill_payment_order", {
            p_razorpay_order_id: params.razorpayOrderId,
            p_razorpay_payment_id: params.razorpayPaymentId,
            p_razorpay_signature: params.razorpaySignature,
            p_verified_amount_paise: params.verifiedAmountPaise,
            p_verified_currency: params.verifiedCurrency,
            p_generated_license_key: candidateKey,
        });

        if (error) {
            if (error.code === "23505" && (error.message ?? "").includes("license_key")) {
                lastCollision = error;
                continue;
            }
            if (isMissingPaymentsSchemaError(error)) {
                return {
                    ok: false,
                    status: 503,
                    error: "Payment schema is missing. Apply migration 0005_payments_and_idempotency.sql.",
                };
            }
            console.error("[billmint:payments] fulfill RPC failed:", error.message);
            return {
                ok: false,
                status: 500,
                error: "Could not finalize payment fulfillment right now.",
            };
        }

        const row = (Array.isArray(data) ? data[0] : data) as FulfillRpcRow | undefined;
        if (!row) {
            return { ok: false, status: 500, error: "Empty fulfillment result." };
        }

        if (row.result_status === "not_found") {
            return { ok: false, status: 404, error: "Payment order not found." };
        }
        if (row.result_status === "amount_mismatch") {
            return {
                ok: false,
                status: 400,
                error: "Paid amount or currency does not match the order total.",
            };
        }
        if (row.result_status === "refunded") {
            return {
                ok: false,
                status: 409,
                error: "This order has already been refunded.",
            };
        }
        if (row.result_status === "payment_conflict") {
            return {
                ok: false,
                status: 409,
                error: "Payment ID conflicts with another order record.",
            };
        }
        if (row.result_status === "account_erased") {
            console.error(
                "[billmint:payments] CRITICAL: captured payment for erased account — manual refund required:",
                params.razorpayOrderId,
                params.razorpayPaymentId
            );
            void emitSecurityAlert({
                code: "PAYMENT_AFTER_ACCOUNT_ERASURE",
                severity: "critical",
                message: "Captured Razorpay payment arrived for an erased account; manual refund required.",
                route: "/api/payments/verify",
                actorUserId: row.user_id ?? undefined,
                metadata: {
                    razorpayOrderId: params.razorpayOrderId,
                    razorpayPaymentId: params.razorpayPaymentId,
                },
            });
            return {
                ok: false,
                status: 409,
                error: "This account has been erased and cannot be fulfilled.",
            };
        }

        const plan = normalizePlanId(row.plan ?? params.plan);
        const tier = resolvePlanTier(plan);
        if (row.license_key) {
            invalidateLicenseCache(row.license_key);
        }

        return {
            ok: true,
            alreadyFulfilled: Boolean(row.already_fulfilled),
            status: "paid",
            orderId: row.order_id ?? "",
            razorpayOrderId: params.razorpayOrderId,
            razorpayPaymentId: params.razorpayPaymentId,
            plan,
            tier,
            billingCycle: (row.billing_cycle as BillingCycle) ?? "yearly",
            capabilities: getPlanCapabilities(tier),
            licenseKeyMasked: maskLicenseKey(row.license_key),
            expiresAt: row.license_expires_at,
            boundEmail: params.userEmail,
        };
    }

    console.error("[billmint:payments] license key collision retries exhausted:", lastCollision);
    return {
        ok: false,
        status: 500,
        error: "Could not issue a unique license key. Please retry.",
    };
}

export async function verifyAndFulfillPayment(params: {
    userId: string;
    userEmail: string | null;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
}): Promise<FulfillOutcome> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return {
            ok: false,
            status: 503,
            error: "Payment database is not configured on this server.",
        };
    }

    // 1. Load order and verify ownership.
    const { data: orderData, error: orderError } = await supabase
        .from("payment_orders")
        .select("*")
        .eq("razorpay_order_id", params.razorpayOrderId)
        .maybeSingle();

    if (orderError) {
        if (isMissingPaymentsSchemaError(orderError)) {
            return {
                ok: false,
                status: 503,
                error: "Payment schema is missing. Apply migration 0005_payments_and_idempotency.sql.",
            };
        }
        return { ok: false, status: 500, error: "Could not look up payment order." };
    }

    if (!orderData) {
        return { ok: false, status: 404, error: "Payment order not found." };
    }

    const order = orderData as DbOrderRow;
    if (order.user_id !== params.userId) {
        return {
            ok: false,
            status: 403,
            error: "This payment order belongs to a different BillMint account.",
        };
    }

    // 2. Cryptographically verify Razorpay Checkout signature first.
    const signatureValid = verifyRazorpayPaymentSignature({
        orderId: params.razorpayOrderId,
        paymentId: params.razorpayPaymentId,
        signature: params.razorpaySignature,
    });
    if (!signatureValid) {
        return {
            ok: false,
            status: 400,
            error: "Invalid Razorpay payment signature.",
        };
    }

    // Fast path: if already paid with the same payment ID, return idempotently.
    if (order.status === "paid" && order.razorpay_payment_id === params.razorpayPaymentId) {
        return runAtomicFulfillment({
            razorpayOrderId: params.razorpayOrderId,
            razorpayPaymentId: params.razorpayPaymentId,
            razorpaySignature: params.razorpaySignature,
            verifiedAmountPaise: order.amount_paise,
            verifiedCurrency: order.currency,
            plan: normalizePlanId(order.plan) as CheckoutPlanId,
            userEmail: order.user_email ?? params.userEmail,
        });
    }

    // 3. Defense-in-depth: confirm payment details directly with Razorpay API.
    const paymentRes = await fetchRazorpayPayment(params.razorpayPaymentId);
    if (!paymentRes.ok) {
        return {
            ok: false,
            status: paymentRes.transient ? 502 : 400,
            error: paymentRes.message,
        };
    }

    let payment = paymentRes.data;
    if (payment.order_id !== params.razorpayOrderId) {
        return {
            ok: false,
            status: 400,
            error: "Payment does not match the specified order.",
        };
    }
    if (
        Number(payment.amount) !== Number(order.amount_paise) ||
        payment.currency !== order.currency
    ) {
        return {
            ok: false,
            status: 400,
            error: "Payment amount or currency does not match the order.",
        };
    }

    if (payment.status === "authorized") {
        const capturedRes = await captureRazorpayPayment(
            payment.id,
            order.amount_paise,
            "INR"
        );
        if (!capturedRes.ok) {
            return {
                ok: false,
                status: capturedRes.transient ? 502 : 400,
                error: capturedRes.message,
            };
        }
        payment = capturedRes.data;
    }

    if (payment.status !== "captured") {
        if (payment.status === "failed") {
            await supabase
                .from("payment_orders")
                .update({
                    status: "failed",
                    razorpay_payment_id: payment.id,
                    failure_code: payment.error_code ?? "payment_failed",
                    failure_reason:
                        payment.error_description ?? "Payment failed at gateway.",
                    updated_at: new Date().toISOString(),
                })
                .eq("id", order.id)
                .neq("status", "paid")
                .neq("status", "refunded");
        }
        return {
            ok: false,
            status: payment.status === "failed" ? 402 : 409,
            error:
                payment.status === "failed"
                    ? payment.error_description ?? "Payment failed. Please try again."
                    : `Payment is currently "${payment.status}". Please wait a moment and check status.`,
        };
    }

    // 4. Atomically mark paid and issue account-bound license key in Postgres.
    return runAtomicFulfillment({
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: payment.id,
        razorpaySignature: params.razorpaySignature,
        verifiedAmountPaise: Number(payment.amount),
        verifiedCurrency: payment.currency,
        plan: normalizePlanId(order.plan) as CheckoutPlanId,
        userEmail: order.user_email ?? params.userEmail,
    });
}

export async function listPaymentOrdersForUser(
    userId: string,
    limit = 15
): Promise<
    | { ok: true; orders: PublicPaymentOrder[] }
    | { ok: false; status: number; error: string }
> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
        return { ok: true, orders: [] };
    }

    const { data, error } = await supabase
        .from("payment_orders")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(Math.max(1, Math.min(limit, 50)));

    if (error) {
        if (isMissingPaymentsSchemaError(error)) {
            return {
                ok: false,
                status: 503,
                error: "Payment schema is missing. Apply migration 0005_payments_and_idempotency.sql.",
            };
        }
        return { ok: false, status: 500, error: "Could not load billing history." };
    }

    return {
        ok: true,
        orders: ((data ?? []) as DbOrderRow[]).map(mapPublicOrder),
    };
}

export async function getAndReconcileOrderForUser(params: {
    userId: string;
    orderId: string;
    reconcile: boolean;
}): Promise<
    | { ok: true; order: PublicPaymentOrder; reconciled: boolean }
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

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        params.orderId
    );

    const query = supabase.from("payment_orders").select("*");
    const { data, error } = isUuid
        ? await query.eq("id", params.orderId).maybeSingle()
        : await query.eq("razorpay_order_id", params.orderId).maybeSingle();

    if (error) {
        if (isMissingPaymentsSchemaError(error)) {
            return {
                ok: false,
                status: 503,
                error: "Payment schema is missing. Apply migration 0005_payments_and_idempotency.sql.",
            };
        }
        return { ok: false, status: 500, error: "Could not fetch payment order." };
    }

    if (!data) {
        return { ok: false, status: 404, error: "Payment order not found." };
    }

    const order = data as DbOrderRow;
    if (order.user_id !== params.userId) {
        return { ok: false, status: 403, error: "Access denied for this order." };
    }

    if (!params.reconcile || order.status === "paid" || order.status === "refunded" || !order.razorpay_order_id) {
        return { ok: true, order: mapPublicOrder(order), reconciled: false };
    }

    const paymentsRes = await fetchRazorpayOrderPayments(order.razorpay_order_id);
    if (!paymentsRes.ok) {
        return { ok: true, order: mapPublicOrder(order), reconciled: false };
    }

    const items = paymentsRes.data.items ?? [];
    const captured = items.find((p) => p.status === "captured");
    const authorized = !captured ? items.find((p) => p.status === "authorized") : undefined;
    let winning = captured;

    if (!winning && authorized) {
        const cap = await captureRazorpayPayment(
            authorized.id,
            order.amount_paise,
            "INR"
        );
        if (cap.ok && cap.data.status === "captured") {
            winning = cap.data;
        }
    }

    if (winning) {
        const fulfilled = await runAtomicFulfillment({
            razorpayOrderId: order.razorpay_order_id,
            razorpayPaymentId: winning.id,
            razorpaySignature: null,
            verifiedAmountPaise: Number(winning.amount),
            verifiedCurrency: winning.currency,
            plan: normalizePlanId(order.plan) as CheckoutPlanId,
            userEmail: order.user_email,
        });
        if (fulfilled.ok) {
            const { data: refreshed } = await supabase
                .from("payment_orders")
                .select("*")
                .eq("id", order.id)
                .single();
            if (refreshed) {
                return {
                    ok: true,
                    order: mapPublicOrder(refreshed as DbOrderRow),
                    reconciled: true,
                };
            }
        }
    }

    return { ok: true, order: mapPublicOrder(order), reconciled: false };
}

type RazorpayWebhookPayload = {
    event?: string;
    payload?: {
        payment?: {
            entity?: {
                id?: string;
                order_id?: string | null;
                amount?: number;
                currency?: string;
                status?: string;
                error_code?: string | null;
                error_description?: string | null;
            };
        };
        order?: {
            entity?: {
                id?: string;
                amount?: number;
                amount_paid?: number;
                currency?: string;
                status?: string;
            };
        };
        refund?: {
            entity?: {
                id?: string;
                payment_id?: string;
                status?: string;
            };
        };
        subscription?: {
            entity?: RazorpaySubscriptionResponse;
        };
    };
};

export async function processRazorpayWebhookEvent(params: {
    eventIdHeader: string | null;
    rawBody: string;
}): Promise<
    | { ok: true; duplicate: boolean; status: string }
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

    let parsed: RazorpayWebhookPayload;
    try {
        parsed = JSON.parse(params.rawBody) as RazorpayWebhookPayload;
    } catch {
        return { ok: false, status: 400, error: "Invalid webhook JSON body." };
    }

    const eventType = typeof parsed.event === "string" ? parsed.event.trim() : "unknown";
    const payloadHash = crypto
        .createHash("sha256")
        .update(params.rawBody, "utf8")
        .digest("hex");
    const eventId = (params.eventIdHeader?.trim() || `hash:${payloadHash}`).slice(0, 128);

    const paymentEntity = parsed.payload?.payment?.entity;
    const orderEntity = parsed.payload?.order?.entity;
    const refundEntity = parsed.payload?.refund?.entity;

    const rzpOrderId = paymentEntity?.order_id ?? orderEntity?.id ?? null;
    const rzpPaymentId = paymentEntity?.id ?? refundEntity?.payment_id ?? null;

    // 1. Insert webhook event for strict idempotency / deduplication.
    const { error: insertErr } = await supabase
        .from("payment_webhook_events")
        .insert({
            event_id: eventId,
            event_type: eventType,
            razorpay_order_id: rzpOrderId,
            razorpay_payment_id: rzpPaymentId,
            payload_hash: payloadHash,
            status: "processing",
            received_at: new Date().toISOString(),
        });

    if (insertErr) {
        if (insertErr.code === "23505") {
            const { data: existingEvent, error: existingErr } = await supabase
                .from("payment_webhook_events")
                .select("status, received_at")
                .eq("event_id", eventId)
                .maybeSingle();

            if (existingErr || !existingEvent) {
                return { ok: false, status: 503, error: "Could not inspect webhook event state." };
            }

            if (existingEvent.status === "processed" || existingEvent.status === "ignored") {
                return { ok: true, duplicate: true, status: "duplicate" };
            }

            const ageMs = Date.now() - new Date(existingEvent.received_at).getTime();
            if (existingEvent.status === "processing" && ageMs < 2 * 60_000) {
                return { ok: false, status: 503, error: "Webhook event is currently being processed." };
            }

            const { data: reclaimed } = await supabase
                .from("payment_webhook_events")
                .update({
                    status: "processing",
                    error_message: null,
                    received_at: new Date().toISOString(),
                })
                .eq("event_id", eventId)
                .eq("status", existingEvent.status)
                .eq("received_at", existingEvent.received_at)
                .select("event_id")
                .maybeSingle();

            if (!reclaimed) {
                return { ok: false, status: 503, error: "Webhook event is being retried." };
            }
        } else if (isMissingPaymentsSchemaError(insertErr)) {
            return {
                ok: false,
                status: 503,
                error: "Payment webhook schema is missing. Apply migration 0005_payments_and_idempotency.sql.",
            };
        } else {
            console.error("[billmint:webhook] event insert failed:", insertErr.message);
            return { ok: false, status: 500, error: "Could not record webhook event." };
        }
    }

    const markEvent = async (
        status: "processed" | "ignored" | "failed",
        errorMessage?: string
    ) => {
        await supabase
            .from("payment_webhook_events")
            .update({
                status,
                error_message: errorMessage ?? null,
                processed_at: new Date().toISOString(),
            })
            .eq("event_id", eventId);
    };

    try {
        if (eventType === "payment.captured" || eventType === "order.paid") {
            if (!rzpOrderId || !rzpPaymentId) {
                await markEvent("ignored", "Missing order_id or payment_id");
                return { ok: true, duplicate: false, status: "ignored" };
            }

            const { data: orderRow, error: orderLookupErr } = await supabase
                .from("payment_orders")
                .select("plan, user_email, amount_paise, currency")
                .eq("razorpay_order_id", rzpOrderId)
                .maybeSingle();

            if (orderLookupErr) {
                await markEvent("failed", orderLookupErr.message);
                return { ok: false, status: 503, error: "Temporary database error looking up order." };
            }

            if (!orderRow) {
                await markEvent("ignored", "Order not found in BillMint");
                return { ok: true, duplicate: false, status: "ignored" };
            }

            const amountPaise = Number(
                paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount ?? 0
            );
            const currency = String(paymentEntity?.currency ?? orderEntity?.currency ?? "");

            const fulfilled = await runAtomicFulfillment({
                razorpayOrderId: rzpOrderId,
                razorpayPaymentId: rzpPaymentId,
                razorpaySignature: null,
                verifiedAmountPaise: amountPaise,
                verifiedCurrency: currency,
                plan: normalizePlanId(orderRow.plan) as CheckoutPlanId,
                userEmail: orderRow.user_email ?? null,
            });

            if (!fulfilled.ok) {
                await markEvent("failed", fulfilled.error);
                if (fulfilled.status >= 500) {
                    // Delete lock so Razorpay can retry cleanly on transient failures.
                    await supabase
                        .from("payment_webhook_events")
                        .delete()
                        .eq("event_id", eventId);
                    return { ok: false, status: fulfilled.status, error: fulfilled.error };
                }
                return { ok: true, duplicate: false, status: "ignored" };
            }

            await markEvent("processed");
            return {
                ok: true,
                duplicate: false,
                status: fulfilled.alreadyFulfilled ? "already_fulfilled" : "processed",
            };
        }

        if (eventType === "payment.failed") {
            if (rzpOrderId) {
                const { error: failErr } = await supabase
                    .from("payment_orders")
                    .update({
                        status: "failed",
                        razorpay_payment_id: rzpPaymentId,
                        failure_code: paymentEntity?.error_code ?? "payment_failed",
                        failure_reason:
                            paymentEntity?.error_description ?? "Payment failed.",
                        updated_at: new Date().toISOString(),
                    })
                    .eq("razorpay_order_id", rzpOrderId)
                    .neq("status", "paid")
                    .neq("status", "refunded");
                if (failErr) {
                    await markEvent("failed", failErr.message);
                    return { ok: false, status: 503, error: "Could not record failed payment state." };
                }
            }
            await markEvent("processed");
            return { ok: true, duplicate: false, status: "processed" };
        }

        if (eventType === "refund.processed" || eventType === "payment.refunded") {
            const { data, error: refundErr } = await supabase.rpc(
                "revoke_payment_order_on_refund",
                {
                    p_razorpay_order_id: rzpOrderId,
                    p_razorpay_payment_id: rzpPaymentId,
                    p_reason: `Razorpay webhook: ${eventType}`,
                }
            );

            if (refundErr) {
                await markEvent("failed", refundErr.message);
                await supabase
                    .from("payment_webhook_events")
                    .delete()
                    .eq("event_id", eventId);
                return { ok: false, status: 500, error: "Could not process refund revocation." };
            }

            const row = (Array.isArray(data) ? data[0] : data) as
                | { license_key?: string | null }
                | undefined;
            if (row?.license_key) {
                invalidateLicenseCache(row.license_key);
            }

            await markEvent("processed");
            return { ok: true, duplicate: false, status: "processed" };
        }

        if (eventType.startsWith("subscription.")) {
            const subResult = await handleRazorpaySubscriptionWebhook({
                eventType,
                subscriptionEntity: parsed.payload?.subscription?.entity,
            });
            if (subResult.status === "failed") {
                await markEvent("failed", subResult.note);
                await supabase
                    .from("payment_webhook_events")
                    .delete()
                    .eq("event_id", eventId);
                return { ok: false, status: 500, error: subResult.note ?? "Subscription webhook failed." };
            }
            await markEvent(subResult.status, subResult.note);
            return { ok: true, duplicate: false, status: subResult.status };
        }

        await markEvent("ignored", `Unhandled event type: ${eventType}`);
        return { ok: true, duplicate: false, status: "ignored" };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await markEvent("failed", message);
        await supabase
            .from("payment_webhook_events")
            .delete()
            .eq("event_id", eventId);
        return { ok: false, status: 500, error: "Webhook processing error." };
    }
}
