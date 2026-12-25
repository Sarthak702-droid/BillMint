import { NextRequest, NextResponse } from "next/server";

import { ReminderSettingsUpdateSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import {
    getRemindersDashboardForUser,
    updateReminderSettingsForUser,
} from "@/lib/server/reminderStore";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";
import { getWorkspaceSettings } from "@/lib/server/workspaceSettingsStore";

const REMINDER_READ_LIMIT = 60;
const REMINDER_WRITE_LIMIT = 25;
const REMINDER_WINDOW_MS = 60_000;
const MAX_SETTINGS_BODY_BYTES = 16 * 1024;

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `reminders-get:${getClientKey(req)}`,
        REMINDER_READ_LIMIT,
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

    const gate = await requirePlanTier(req, "pro", { requireAuth: true, allowGrace: true, requiredFeature: "auto_reminders", requiredPermission: "view_invoices" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to use Payment Reminders." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload Payment Reminders for active account.",
            },
            { status: 409 }
        );
    }

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await getRemindersDashboardForUser(workspaceOwnerId);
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
            settings: res.settings,
            logs: res.logs,
            summary: res.summary,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function PUT(req: NextRequest) {
    const limited = await checkRateLimit(
        `reminders-put:${getClientKey(req)}`,
        REMINDER_WRITE_LIMIT,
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
            { ok: false, error: "Sign in with Google to use Payment Reminders." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reload Payment Reminders before saving.",
            },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        ReminderSettingsUpdateSchema,
        MAX_SETTINGS_BODY_BYTES
    );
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
    const res = await updateReminderSettingsForUser(workspaceOwnerId, parsed.data);
    if (!res.ok) {
        return NextResponse.json(
            { ok: false, error: res.error },
            { status: res.unavailable ? 503 : 500 }
        );
    }

    return NextResponse.json(
        { ok: true, userId, settings: res.settings },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
