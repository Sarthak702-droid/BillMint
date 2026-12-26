import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { auth } from "@/lib/auth";
import { PRIVACY_NOTICE_VERSION } from "@/lib/legal";
import { hardDeleteAccountData } from "@/lib/server/accountDataStore";
import { recordAuditLog } from "@/lib/server/auditLog";
import { recordConsentLog } from "@/lib/server/consentStore";
import { hashIpForLog } from "@/lib/server/fieldEncryption";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { getSessionUserFromRequest } from "@/lib/server/requirePlan";
import { emitSecurityAlert } from "@/lib/server/securityAlert";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;
const IP_LIMIT = 10;
const USER_LIMIT = 5;
const WINDOW_MS = 60 * 60_000; // 1 hour

const DeleteAccountSchema = z.object({
    confirmText: z.literal("DELETE", {
        errorMap: () => ({ message: 'Type "DELETE" to confirm permanent account erasure.' }),
    }),
    acknowledgePermanent: z.literal(true, {
        errorMap: () => ({
            message: "Please confirm you understand this action is permanent and cannot be undone.",
        }),
    }),
});

/**
 * POST /api/account/delete
 * DPDP Rules, 2025 Rule 11 — Right to Erasure (Hard Delete).
 *
 * Permanently erases user operational & PII records across Supabase tables via
 * `public.hard_delete_user_account` RPC, records withdrawal consent & 12-month
 * security audit proof (without raw email/name), and clears the session cookie.
 *
 * Statutory tax/billing records (`payment_orders`) and 12-month security logs
 * (`saas_audit_logs`) are retained with personal fields scrubbed where lawful.
 */
export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `acct-del:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(
            ipLimit,
            "Too many account deletion attempts. Please try again later."
        );
    }

    const user = await getSessionUserFromRequest(req);
    if (!user) {
        return NextResponse.json(
            { ok: false, error: "Sign in to delete your account and cloud data." },
            {
                status: 401,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(ipLimit),
                },
            }
        );
    }

    const userLimit = await checkCompositeRateLimit([
        {
            key: `acct-del:user:${user.id}`,
            limit: USER_LIMIT,
            windowMs: WINDOW_MS,
        },
    ]);
    if (!userLimit.allowed) {
        return rateLimitResponse(
            userLimit,
            "Too many account deletion attempts. Please wait before retrying."
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== user.id) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload the page before deleting your account.",
            },
            { status: 409, headers: { "Cache-Control": "no-store" } }
        );
    }

    const parsed = await parseJsonBody(req, DeleteAccountSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const deleteRes = await hardDeleteAccountData(user);
    if (!deleteRes.ok) {
        void recordAuditLog({
            workspaceOwnerId: user.id,
            actorUserId: user.id,
            actorRole: "user",
            action: "account.delete_failed",
            resource: "/api/account/delete",
            status: "failed",
            req,
            metadata: { unavailable: Boolean(deleteRes.unavailable) },
        });
        void emitSecurityAlert({
            code: "ACCOUNT_DELETE_FAILED",
            severity: "high",
            message: "Hard-delete account RPC failed during DPDP Rule 11 erasure request.",
            route: "/api/account/delete",
            actorUserId: user.id,
            ipHash: hashIpForLog(ip),
            metadata: { unavailable: Boolean(deleteRes.unavailable) },
        });
        return NextResponse.json(
            { ok: false, error: deleteRes.error },
            {
                status: deleteRes.unavailable ? 503 : 500,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(userLimit),
                },
            }
        );
    }

    // Record consent withdrawal & erasure proof without storing raw email/name.
    await Promise.allSettled([
        recordConsentLog({
            userId: user.id,
            purpose: "account_auth",
            action: "withdrawn",
            accepted: false,
            noticeVersion: PRIVACY_NOTICE_VERSION,
            source: "account_delete",
            req,
        }),
        recordAuditLog({
            workspaceOwnerId: user.id,
            actorUserId: user.id,
            actorRole: "user",
            action: "account.hard_deleted",
            resource: "/api/account/delete",
            status: "allowed",
            req,
            metadata: {
                erasedAt: deleteRes.erasedAt,
                ...deleteRes.counts,
            },
        }),
    ]);

    const response = NextResponse.json(
        {
            ok: true,
            erasedAt: deleteRes.erasedAt,
            counts: deleteRes.counts,
            retainedForCompliance: {
                paymentOrders:
                    "Statutory tax/billing records (amount, order/payment ID, receipt) retained with personal email & signature scrubbed.",
                auditLogs:
                    "Append-only security & erasure audit logs retained for 12 months under DPDP Rules 6 & 8.",
            },
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                ...buildRateLimitHeaders(userLimit),
            },
        }
    );

    // Best-effort stateless Better Auth session cookie revocation
    try {
        const signOutRes = await auth.api.signOut({
            headers: req.headers,
            asResponse: true,
        });
        const setCookies =
            typeof signOutRes.headers.getSetCookie === "function"
                ? signOutRes.headers.getSetCookie()
                : [];
        for (const cookie of setCookies) {
            response.headers.append("Set-Cookie", cookie);
        }
    } catch {
        // Non-fatal: client also calls signOut() and clears local state.
    }

    return response;
}
