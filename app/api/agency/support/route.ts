import { NextRequest, NextResponse } from "next/server";

import { SupportTicketCreateSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import {
    createSupportTicketForUser,
    listSupportTicketsForUser,
} from "@/lib/server/supportStore";
import { parseJsonBody } from "@/lib/server/validateRequest";
import { AGENCY_SLA_HOURS } from "@/lib/support";

const SUPPORT_READ_LIMIT = 60;
const SUPPORT_WRITE_LIMIT = 15;
const SUPPORT_WINDOW_MS = 60_000;
const MAX_SUPPORT_BODY_BYTES = 64 * 1024;

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `agency-support-get:${getClientKey(req)}`,
        SUPPORT_READ_LIMIT,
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

    const gate = await requirePlanTier(req, "agency", { requireAuth: true, allowGrace: true, requireAdminPortal: true, requiredFeature: "priority_reminders" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to access Priority Support." },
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

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await listSupportTicketsForUser(workspaceOwnerId);
    if (!res.ok) {
        return NextResponse.json(
            { ok: false, error: res.error },
            { status: res.unavailable ? 503 : 500 }
        );
    }

    return NextResponse.json(
        {
            ok: true,
            userId,
            priorityDeliveryActive: true,
            slaHours: AGENCY_SLA_HOURS,
            tickets: res.tickets,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `agency-support-post:${getClientKey(req)}`,
        SUPPORT_WRITE_LIMIT,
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

    const gate = await requirePlanTier(req, "agency", { requireAuth: true, requireAdminPortal: true, requiredFeature: "priority_reminders" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to create a priority ticket." },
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
        SupportTicketCreateSchema,
        MAX_SUPPORT_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await createSupportTicketForUser(workspaceOwnerId, parsed.data);
    if (!res.ok) {
        const status = res.badRequest ? 400 : res.unavailable ? 503 : 500;
        return NextResponse.json({ ok: false, error: res.error }, { status });
    }

    return NextResponse.json(
        { ok: true, userId, ticket: res.ticket },
        { status: 201, headers: { "Cache-Control": "no-store" } }
    );
}
