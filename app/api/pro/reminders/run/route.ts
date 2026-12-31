import { NextRequest, NextResponse } from "next/server";

import { ReminderRunSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { runRemindersForUser } from "@/lib/server/reminderStore";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";
import { getWorkspaceSettings } from "@/lib/server/workspaceSettingsStore";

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

    const gate = await requirePlanTier(req, "pro", { requireAuth: true, requiredFeature: "auto_reminders", requiredPermission: "manage_reminders" });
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

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    if (gate.entitlement.portalRole === "user") {
        const ws = await getWorkspaceSettings(workspaceOwnerId);
        if (ws.lookupError) {
            return NextResponse.json(
                {
                    ok: false,
                    error: "Could not verify workspace reminder permissions right now. Please retry.",
                },
                { status: 503, headers: { "Cache-Control": "no-store" } }
            );
        }
        if (!ws.settings.allowUserReminders) {
            return NextResponse.json(
                {
                    ok: false,
                    code: "REMINDERS_DISABLED_BY_ADMIN",
                    error: "Reminders are currently disabled for Team Users by your Workspace Admin.",
                },
                { status: 403, headers: { "Cache-Control": "no-store" } }
            );
        }
    }
    const res = await runRemindersForUser(workspaceOwnerId, {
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
            telegramSent: res.telegramSent ?? 0,
            skippedCount: res.skippedCount,
            logs: res.logs,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
