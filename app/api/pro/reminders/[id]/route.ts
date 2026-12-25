import { NextRequest, NextResponse } from "next/server";

import { ReminderLogPatchSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { updateReminderLogStatusForUser } from "@/lib/server/reminderStore";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

const REMINDER_PATCH_LIMIT = 60;
const REMINDER_WINDOW_MS = 60_000;
const MAX_PATCH_BODY_BYTES = 2 * 1024;

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `reminders-patch:${getClientKey(req)}`,
        REMINDER_PATCH_LIMIT,
        REMINDER_WINDOW_MS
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

    const gate = await requirePlanTier(req, "pro", { requireAuth: true, requiredFeature: "auto_reminders", requiredPermission: "manage_reminders" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to update Payment Reminders." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload Payment Reminders before updating.",
            },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        ReminderLogPatchSchema,
        MAX_PATCH_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const { id } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await updateReminderLogStatusForUser(workspaceOwnerId, id, parsed.data.status);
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
        { ok: true, userId, log: res.log },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
