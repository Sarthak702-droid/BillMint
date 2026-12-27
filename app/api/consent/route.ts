import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { PRIVACY_NOTICE_VERSION } from "@/lib/legal";
import { recordAuditLog } from "@/lib/server/auditLog";
import {
    listConsentLogsForUser,
    recordConsentLog,
} from "@/lib/server/consentStore";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { getSessionUserFromRequest } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;
const READ_LIMIT = 40;
const WRITE_LIMIT = 30;
const WINDOW_MS = 60_000;

const ConsentPostSchema = z.object({
    purpose: z.enum([
        "account_auth",
        "cloud_sync",
        "waitlist_marketing",
        "payment_reminders",
        "billing",
    ]),
    accepted: z.boolean(),
    action: z.enum(["granted", "withdrawn"]).optional(),
    noticeVersion: z.string().trim().min(1).max(40).optional(),
    source: z.string().trim().min(1).max(80).optional(),
    email: z.string().trim().email().max(160).optional(),
});

/**
 * GET /api/consent
 * Returns the signed-in user's append-only DPDP Rule 3 consent history.
 */
export async function GET(req: NextRequest) {
    const ip = getClientKey(req);
    const limited = await checkCompositeRateLimit([
        { key: `consent-get:ip:${ip}`, limit: READ_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!limited.allowed) return rateLimitResponse(limited);

    const user = await getSessionUserFromRequest(req);
    if (!user) {
        return NextResponse.json(
            { ok: false, error: "Sign in to view your consent history." },
            {
                status: 401,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(limited),
                },
            }
        );
    }

    const res = await listConsentLogsForUser(user.id, 50);
    return NextResponse.json(
        {
            ok: true,
            noticeVersion: PRIVACY_NOTICE_VERSION,
            logs: res.logs,
            unavailable: Boolean(res.unavailable),
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                ...buildRateLimitHeaders(limited),
            },
        }
    );
}

/**
 * POST /api/consent
 * Records explicit DPDP Rule 3 consent grant or withdrawal.
 * Unauthenticated callers may ONLY record `waitlist_marketing` with an email
 * (stored solely as a salted SHA-256 hash).
 */
export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `consent-post:ip:${ip}`, limit: WRITE_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) return rateLimitResponse(ipLimit);

    const parsed = await parseJsonBody(req, ConsentPostSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const user = await getSessionUserFromRequest(req);
    const { purpose, accepted, source, noticeVersion } = parsed.data;
    const action = parsed.data.action ?? (accepted ? "granted" : "withdrawn");

    if (!user && purpose !== "waitlist_marketing") {
        return NextResponse.json(
            { ok: false, error: "Sign in first to record consent for this purpose." },
            {
                status: 401,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(ipLimit),
                },
            }
        );
    }

    if (!user && !parsed.data.email) {
        return NextResponse.json(
            { ok: false, error: "A valid email address is required for waitlist consent." },
            {
                status: 400,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(ipLimit),
                },
            }
        );
    }

    const result = await recordConsentLog({
        userId: user?.id ?? null,
        email: user?.email ?? parsed.data.email ?? null,
        purpose,
        action,
        accepted,
        noticeVersion: noticeVersion ?? PRIVACY_NOTICE_VERSION,
        source: source ?? "api",
        req,
    });

    if (!result.ok) {
        return NextResponse.json(
            {
                ok: false,
                persisted: false,
                error: "Could not record consent right now. Please try again.",
            },
            {
                status: 503,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(ipLimit),
                },
            }
        );
    }

    if (user) {
        void recordAuditLog({
            workspaceOwnerId: user.id,
            actorUserId: user.id,
            actorRole: "user",
            action: action === "withdrawn" ? "consent.withdrawn" : "consent.recorded",
            resource: "/api/consent",
            status: "allowed",
            req,
            metadata: {
                purpose,
                noticeVersion: noticeVersion ?? PRIVACY_NOTICE_VERSION,
            },
        });
    }

    return NextResponse.json(
        {
            ok: true,
            persisted: result.persisted,
            noticeVersion: noticeVersion ?? PRIVACY_NOTICE_VERSION,
            purpose,
            action,
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                ...buildRateLimitHeaders(ipLimit),
            },
        }
    );
}
