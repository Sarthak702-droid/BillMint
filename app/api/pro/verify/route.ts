import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { verifyProLicenseKey } from "@/lib/server/proLicense";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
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
            { ok: false, valid: false, error: "Too many verification attempts. Please try again shortly." },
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

    const result = await verifyProLicenseKey(parsed.data.licenseKey);
    return NextResponse.json(
        {
            ok: true,
            valid: result.valid,
            ...(result.valid && result.plan ? { plan: result.plan } : {}),
        },
        { status: 200 }
    );
}
