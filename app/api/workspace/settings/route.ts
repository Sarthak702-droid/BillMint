import { NextRequest, NextResponse } from "next/server";

import { WorkspaceSettingsUpdateSchema } from "@/lib/schemas";
import { recordAuditLog } from "@/lib/server/auditLog";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";
import {
    getWorkspaceSettings,
    upsertWorkspaceSettings,
} from "@/lib/server/workspaceSettingsStore";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 16 * 1024;
const READ_LIMIT = 60;
const WRITE_LIMIT = 20;
const WINDOW_MS = 60_000;

/**
 * GET: Returns workspace settings configured by the Admin.
 * Both the Admin and active Team Users read the same settings (zero billing leaks).
 */
export async function GET(req: NextRequest) {
    const ip = getClientKey(req);
    const limited = await checkCompositeRateLimit([
        { key: `ws-settings-get:ip:${ip}`, limit: READ_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!limited.allowed) return rateLimitResponse(limited);

    const entitlement = await resolveRequestEntitlement(req);
    if (!entitlement.authenticated || !entitlement.user) {
        return NextResponse.json(
            { ok: false, error: "Sign in to load workspace settings." },
            {
                status: 401,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(limited),
                },
            }
        );
    }

    const ownerId = entitlement.workspaceOwnerId ?? entitlement.user.id;
    const result = await getWorkspaceSettings(ownerId);
    if (result.lookupError) {
        return NextResponse.json(
            { ok: false, error: "Could not load workspace settings right now." },
            {
                status: 503,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(limited),
                },
            }
        );
    }

    return NextResponse.json(
        {
            ok: true,
            settings: result.settings,
            persisted: result.persisted,
            canEdit: entitlement.canManageSettings && entitlement.portalRole === "admin",
            portalRole: entitlement.portalRole,
            workspaceRole: entitlement.workspaceRole,
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                ...buildRateLimitHeaders(limited),
            },
        }
    );
}

/**
 * PUT: Admin-only workspace settings update.
 * Invited Team Users strictly receive 403 Forbidden.
 */
export async function PUT(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `ws-settings-put:ip:${ip}`, limit: WRITE_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) return rateLimitResponse(ipLimit);

    const entitlement = await resolveRequestEntitlement(req);
    if (!entitlement.authenticated || !entitlement.user) {
        return NextResponse.json(
            { ok: false, error: "Sign in to update workspace settings." },
            {
                status: 401,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(ipLimit),
                },
            }
        );
    }

    const userLimit = await checkCompositeRateLimit([
        {
            key: `ws-settings-put:user:${entitlement.user.id}`,
            limit: WRITE_LIMIT,
            windowMs: WINDOW_MS,
        },
    ]);
    if (!userLimit.allowed) return rateLimitResponse(userLimit);

    const ownerId = entitlement.workspaceOwnerId ?? entitlement.user.id;

    if (entitlement.portalRole !== "admin" || !entitlement.canManageSettings) {
        void recordAuditLog({
            workspaceOwnerId: ownerId,
            actorUserId: entitlement.user.id,
            actorRole: entitlement.workspaceRole,
            action: "workspace.settings_update_denied",
            resource: "/api/workspace/settings",
            status: "denied",
            req,
        });
        return NextResponse.json(
            {
                ok: false,
                code: "ADMIN_ONLY",
                error: "Only the Workspace Admin can change product settings.",
            },
            {
                status: 403,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(userLimit),
                },
            }
        );
    }

    const parsed = await parseJsonBody(
        req,
        WorkspaceSettingsUpdateSchema,
        MAX_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const saved = await upsertWorkspaceSettings(
        ownerId,
        entitlement.user.id,
        parsed.data
    );
    if (!saved.ok) {
        return NextResponse.json(
            { ok: false, error: saved.error },
            {
                status: saved.unavailable ? 503 : 500,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(userLimit),
                },
            }
        );
    }

    void recordAuditLog({
        workspaceOwnerId: ownerId,
        actorUserId: entitlement.user.id,
        actorRole: entitlement.workspaceRole,
        action: "workspace.settings_updated",
        resource: "/api/workspace/settings",
        status: "allowed",
        req,
        metadata: {
            defaultCurrency: saved.settings.defaultCurrency,
            defaultDocumentType: saved.settings.defaultDocumentType,
            hidePricingFromUsers: saved.settings.hidePricingFromUsers,
        },
    });

    return NextResponse.json(
        {
            ok: true,
            settings: saved.settings,
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                ...buildRateLimitHeaders(userLimit),
            },
        }
    );
}
