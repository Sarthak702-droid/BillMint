import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import {
    getPlanCapabilities,
    isValidLicenseKeyFormat,
    maskLicenseKey,
    normalizeLicenseKey,
    resolvePlanTier,
} from "@/lib/plans";
import { verifyProLicenseKey } from "@/lib/server/proLicense";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { getSessionUserFromRequest } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

const MAX_VERIFY_BODY_BYTES = 4 * 1024;
const VERIFY_RATE_LIMIT = 15;
const VERIFY_RATE_WINDOW_MS = 60_000;

const VerifyPayloadSchema = z.object({
    licenseKey: z.string().trim().min(1, "License key is required").max(64),
});

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `pro-verify:${getClientKey(req)}`,
        VERIFY_RATE_LIMIT,
        VERIFY_RATE_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            {
                ok: false,
                valid: false,
                error: "Too many verification attempts. Please try again shortly.",
            },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const parsed = await parseJsonBody(
        req,
        VerifyPayloadSchema,
        MAX_VERIFY_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const normalizedKey = normalizeLicenseKey(parsed.data.licenseKey);
    if (!isValidLicenseKeyFormat(normalizedKey)) {
        return NextResponse.json(
            {
                ok: false,
                valid: false,
                error: "Invalid key format. Expected BM-PRO-XXXX-XXXX or BM-AGY-XXXX-XXXX.",
            },
            { status: 400 }
        );
    }

    const user = await getSessionUserFromRequest(req);
    const result = await verifyProLicenseKey(
        normalizedKey,
        user
            ? {
                  userId: user.id,
                  email: user.email,
                  emailVerified: user.emailVerified,
              }
            : undefined,
        { bindIfUnbound: Boolean(user?.id) }
    );

    if (result.lookupError) {
        return NextResponse.json(
            {
                ok: false,
                valid: false,
                error:
                    result.error ??
                    "Unable to verify license key right now. Please try again shortly.",
            },
            { status: 503 }
        );
    }

    if (result.conflict) {
        return NextResponse.json(
            {
                ok: false,
                valid: false,
                error:
                    result.error ??
                    "This license key is bound to another BillMint account.",
            },
            { status: 403 }
        );
    }

    if (!result.valid || !result.plan) {
        return NextResponse.json(
            {
                ok: true,
                valid: false,
                plan: "free",
                tier: "free",
                capabilities: getPlanCapabilities("free"),
                error:
                    result.error ??
                    "License key not recognized, revoked, or expired.",
            },
            { status: 200 }
        );
    }

    const tier = result.tier ?? resolvePlanTier(result.plan);
    return NextResponse.json(
        {
            ok: true,
            valid: true,
            plan: result.plan,
            tier,
            capabilities: getPlanCapabilities(tier),
            boundToUser: Boolean(result.boundToUser),
            boundEmail: result.boundEmail ?? null,
            licenseKeyMasked: maskLicenseKey(normalizedKey),
            source: result.source,
        },
        { status: 200 }
    );
}
