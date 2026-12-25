import { NextRequest, NextResponse } from "next/server";

import { ReminderSettingsUpdateSchema } from "@/lib/schemas";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import {
    getRemindersDashboardForUser,
    updateReminderSettingsForUser,
} from "@/lib/server/reminderStore";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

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

    const gate = await requirePlanTier(req, "pro", { requireAuth: true });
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

    const res = await getRemindersDashboardForUser(userId);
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

    const gate = await requirePlanTier(req, "pro", { requireAuth: true });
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

    const res = await updateReminderSettingsForUser(userId, parsed.data);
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
