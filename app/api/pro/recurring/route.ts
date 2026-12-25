import { NextRequest, NextResponse } from "next/server";

import {
    RecurringScheduleCreateSchema,
} from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import {
    createRecurringScheduleForUser,
    listRecurringSchedulesForUser,
} from "@/lib/server/recurringStore";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

const MAX_RECURRING_BODY_BYTES = 512 * 1024;
const RECURRING_READ_LIMIT = 60;
const RECURRING_WRITE_LIMIT = 25;
const RECURRING_WINDOW_MS = 60_000;

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `recurring-list:${getClientKey(req)}`,
        RECURRING_READ_LIMIT,
        RECURRING_WINDOW_MS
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

    const gate = await requirePlanTier(req, "pro", { requireAuth: true, allowGrace: true, requiredFeature: "recurring_invoices", requiredPermission: "view_invoices" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to use Recurring Invoices." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload Recurring Invoices for active account.",
            },
            { status: 409 }
        );
    }

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await listRecurringSchedulesForUser(workspaceOwnerId);
    if (!res.ok) {
        return NextResponse.json(
            { ok: false, error: res.error },
            { status: res.unavailable ? 503 : 500 }
        );
    }

    return NextResponse.json(
        { ok: true, userId, schedules: res.schedules },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `recurring-create:${getClientKey(req)}`,
        RECURRING_WRITE_LIMIT,
        RECURRING_WINDOW_MS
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

    const gate = await requirePlanTier(req, "pro", { requireAuth: true, requiredFeature: "recurring_invoices", requiredPermission: "create_invoices" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to use Recurring Invoices." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload Recurring Invoices before creating a schedule.",
            },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        RecurringScheduleCreateSchema,
        MAX_RECURRING_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await createRecurringScheduleForUser(workspaceOwnerId, parsed.data);
    if (!res.ok) {
        const status = res.badRequest ? 400 : res.unavailable ? 503 : 500;
        return NextResponse.json({ ok: false, error: res.error }, { status });
    }

    return NextResponse.json(
        { ok: true, userId, schedule: res.schedule },
        { status: 201, headers: { "Cache-Control": "no-store" } }
    );
}
