import { NextRequest, NextResponse } from "next/server";

import { RecurringScheduleUpdateSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import {
    deleteRecurringScheduleForUser,
    triggerRecurringScheduleNowForUser,
    updateRecurringScheduleForUser,
} from "@/lib/server/recurringStore";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

const MAX_RECURRING_PATCH_BYTES = 512 * 1024;
const RECURRING_WRITE_LIMIT = 30;
const RECURRING_WINDOW_MS = 60_000;

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `recurring-update:${getClientKey(req)}`,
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
                error: "Signed-in account changed. Reload Recurring Invoices before updating.",
            },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        RecurringScheduleUpdateSchema,
        MAX_RECURRING_PATCH_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const { id } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await updateRecurringScheduleForUser(workspaceOwnerId, id, parsed.data);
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
        { ok: true, userId, schedule: res.schedule },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function DELETE(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `recurring-delete:${getClientKey(req)}`,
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

    const gate = await requirePlanTier(req, "pro", { requireAuth: true, requiredFeature: "recurring_invoices", requiredPermission: "delete_invoices" });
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
                error: "Signed-in account changed. Reload Recurring Invoices before deleting.",
            },
            { status: 409 }
        );
    }

    const { id } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await deleteRecurringScheduleForUser(workspaceOwnerId, id);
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
        { ok: true, userId },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function POST(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `recurring-trigger:${getClientKey(req)}`,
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
                error: "Signed-in account changed. Reload Recurring Invoices before generating.",
            },
            { status: 409 }
        );
    }

    const { id } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await triggerRecurringScheduleNowForUser(workspaceOwnerId, id);
    if (!res.ok) {
        const status = res.notFound
            ? 404
            : res.conflict
              ? 409
              : res.unavailable
                ? 503
                : 500;
        return NextResponse.json({ ok: false, error: res.error }, { status });
    }

    return NextResponse.json(
        {
            ok: true,
            userId,
            schedule: res.schedule,
            generatedInvoice: res.generatedInvoice,
            invoiceNumber: res.invoiceNumber,
            emailSent: res.emailSent,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
