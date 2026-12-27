export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { isValidPaymentLinkSlug } from "@/lib/paymentLink";
import {
    getPublicPaymentLinkBySlug,
    recordPublicPaymentLinkEvent,
} from "@/lib/server/paymentLinkStore";
import {
    checkRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { parseJsonBody } from "@/lib/server/validateRequest";

const MAX_BODY_BYTES = 1024;
const READ_LIMIT = 60;
const TRACK_LIMIT = 30;
const WINDOW_MS = 60_000;

const TrackEventSchema = z.object({
    eventType: z.enum(["view", "upi_click", "pdf_print"]).default("view"),
});

export async function GET(
    req: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    if (!isValidPaymentLinkSlug(slug)) {
        return NextResponse.json(
            { ok: false, error: "Invalid invoice link." },
            { status: 404, headers: { "Cache-Control": "no-store" } }
        );
    }

    const limited = await checkRateLimit(
        `pub-link-get:${getClientKey(req)}`,
        READ_LIMIT,
        WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many requests. Please wait a moment.");
    }

    const payload = await getPublicPaymentLinkBySlug(slug);
    if (!payload) {
        return NextResponse.json(
            { ok: false, error: "Invoice link not found or expired." },
            { status: 404, headers: { "Cache-Control": "no-store" } }
        );
    }

    return NextResponse.json(
        { ok: true, link: payload },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                "X-Robots-Tag": "noindex, nofollow",
            },
        }
    );
}

export async function POST(
    req: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    if (!isValidPaymentLinkSlug(slug)) {
        return NextResponse.json(
            { ok: false, error: "Invalid invoice link." },
            { status: 404, headers: { "Cache-Control": "no-store" } }
        );
    }

    const ip = getClientKey(req);
    const limited = await checkRateLimit(
        `pub-link-track:${ip}:${slug}`,
        TRACK_LIMIT,
        WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many events.");
    }

    const parsed = await parseJsonBody(req, TrackEventSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const result = await recordPublicPaymentLinkEvent({
        slug,
        ip,
        userAgent: req.headers.get("user-agent"),
        eventType: parsed.data.eventType,
    });

    return NextResponse.json(
        { ok: true, recorded: result.recorded },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                "X-Robots-Tag": "noindex, nofollow",
            },
        }
    );
}
