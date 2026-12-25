export const runtime = "nodejs";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";

import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { parseJsonBody } from "@/lib/server/validateRequest";
import {
    CaPackRequestSchema,
    generateCaPackService,
    MAX_CA_PACK_BODY_BYTES,
    MAX_CA_PACK_INVOICES,
} from "@/services/invoice/server/caPackService";

const CA_PACK_RATE_LIMIT = 10;
const CA_PACK_RATE_WINDOW_MS = 60_000;

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `ca-pack:${getClientKey(req)}`,
        CA_PACK_RATE_LIMIT,
        CA_PACK_RATE_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            {
                error: "Too many CA Pack requests. Please wait a moment and try again.",
            },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const parsed = await parseJsonBody(
        req,
        CaPackRequestSchema,
        MAX_CA_PACK_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    if (parsed.data.invoices.length > MAX_CA_PACK_INVOICES) {
        return NextResponse.json(
            {
                error: `A CA Zip Pack can include up to ${MAX_CA_PACK_INVOICES} invoices per download.`,
            },
            { status: 400 }
        );
    }

    return generateCaPackService(req, parsed.data);
}
