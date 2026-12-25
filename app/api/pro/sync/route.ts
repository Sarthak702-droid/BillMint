import { NextRequest, NextResponse } from "next/server";

import { CloudSyncPushSchema } from "@/lib/schemas";
import {
    pullCloudSyncSnapshot,
    pushCloudSyncSnapshot,
} from "@/lib/server/cloudSyncStore";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { hasRolePermission } from "@/lib/team";
import { parseJsonBody } from "@/lib/server/validateRequest";

const MAX_SYNC_BODY_BYTES = 10 * 1024 * 1024; // 10MB
const SYNC_PULL_LIMIT = 60;
const SYNC_PUSH_LIMIT = 30;
const SYNC_WINDOW_MS = 60_000;

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `cloud-sync-pull:${getClientKey(req)}`,
        SYNC_PULL_LIMIT,
        SYNC_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            { ok: false, error: "Too many sync requests. Please wait." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const gate = await requirePlanTier(req, "pro", { requireAuth: true, allowGrace: true, requiredFeature: "cloud_sync", requiredPermission: "view_invoices" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to use Cloud Sync." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reloading sync for active account.",
            },
            { status: 409 }
        );
    }

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const result = await pullCloudSyncSnapshot(workspaceOwnerId);
    if (!result.ok) {
        return NextResponse.json(
            { ok: false, error: result.error },
            { status: result.unavailable ? 503 : 500 }
        );
    }

    return NextResponse.json(
        {
            ok: true,
            userId,
            ...result.snapshot,
        },
        {
            status: 200,
            headers: { "Cache-Control": "no-store" },
        }
    );
}

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `cloud-sync-push:${getClientKey(req)}`,
        SYNC_PUSH_LIMIT,
        SYNC_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            { ok: false, error: "Too many sync requests. Please wait." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const gate = await requirePlanTier(req, "pro", { requireAuth: true, requiredFeature: "cloud_sync", requiredPermission: "create_invoices" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to use Cloud Sync." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Reloading sync for active account.",
            },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        CloudSyncPushSchema,
        MAX_SYNC_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    // Strip client-supplied tombstones for roles without delete_invoices so synced
    // deletions from an Admin do not block an Editor from pushing new invoices.
    const canDelete = hasRolePermission(gate.entitlement.workspaceRole, "delete_invoices");
    const syncPayload = canDelete
        ? parsed.data
        : { ...parsed.data, deletedInvoices: [] };

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const result = await pushCloudSyncSnapshot(workspaceOwnerId, syncPayload);
    if (!result.ok) {
        return NextResponse.json(
            { ok: false, error: result.error },
            { status: result.unavailable ? 503 : 500 }
        );
    }

    return NextResponse.json(
        {
            ok: true,
            userId,
            ...result.snapshot,
        },
        {
            status: 200,
            headers: { "Cache-Control": "no-store" },
        }
    );
}
