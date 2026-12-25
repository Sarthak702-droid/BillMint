import { NextRequest, NextResponse } from "next/server";

import { SupportTicketUpdateSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { updateSupportTicketStatusForUser } from "@/lib/server/supportStore";
import { parseJsonBody } from "@/lib/server/validateRequest";

const SUPPORT_PATCH_LIMIT = 30;
const SUPPORT_WINDOW_MS = 60_000;
const MAX_SUPPORT_BODY_BYTES = 16 * 1024;

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `agency-support-patch:${getClientKey(req)}`,
        SUPPORT_PATCH_LIMIT,
        SUPPORT_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            { ok: false, error: "Too many requests. Please wait." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const gate = await requirePlanTier(req, "agency", { requireAuth: true });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to update tickets." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            { ok: false, error: "Signed-in account changed. Reload Support." },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        SupportTicketUpdateSchema,
        MAX_SUPPORT_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const { id } = await context.params;
    const res = await updateSupportTicketStatusForUser(
        userId,
        id,
        parsed.data.status
    );
    if (!res.ok) {
        const status = res.notFound
            ? 404
            : res.badRequest
              ? 400
              : res.unavailable
                ? 503
                : 500;
        return NextResponse.json({ ok: false, error: res.error }, { status });
    }

    return NextResponse.json(
        { ok: true, userId, ticket: res.ticket },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
