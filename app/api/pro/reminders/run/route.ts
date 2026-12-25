import { NextRequest, NextResponse } from "next/server";

import { ReminderRunSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { runRemindersForUser } from "@/lib/server/reminderStore";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

const REMINDER_RUN_LIMIT = 12;
const REMINDER_WINDOW_MS = 60_000;
const MAX_RUN_BODY_BYTES = 4 * 1024;

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `reminders-run:${getClientKey(req)}`,
        REMINDER_RUN_LIMIT,
        REMINDER_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            { ok: false, error: "Too many reminder runs. Please wait a minute." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const gate = await requirePlanTier(req, "pro", { requireAuth: true });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to run Payment Reminders." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload Payment Reminders before running.",
            },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(req, ReminderRunSchema, MAX_RUN_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const res = await runRemindersForUser(userId, {
        invoiceNumber: parsed.data.invoiceNumber,
        respectEnabledFlag: false,
    });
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
            createdCount: res.createdCount,
            emailsSent: res.emailsSent,
            emailsFailed: res.emailsFailed,
            whatsappQueued: res.whatsappQueued,
            skippedCount: res.skippedCount,
            logs: res.logs,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
