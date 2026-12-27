export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { recordAuditLog } from "@/lib/server/auditLog";
import {
    revokeWorkspacePaymentLink,
    updateWorkspacePaymentLink,
} from "@/lib/server/paymentLinkStore";
import {
    checkRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { getSessionUserFromRequest, requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

const MAX_BODY_BYTES = 4 * 1024;
const LIMIT = 40;
const WINDOW_MS = 60_000;

const PatchLinkSchema = z
    .object({
        paymentStatus: z.enum(["unpaid", "partial", "paid", "draft"]).optional(),
        paidAmount: z.number().finite().min(0).max(1_000_000_000).optional(),
        isActive: z.boolean().optional(),
    })
    .refine(
        (v) =>
            v.paymentStatus !== undefined ||
            v.paidAmount !== undefined ||
            v.isActive !== undefined,
        { message: "Provide at least one field to update." }
    );

function resolveRequestOrigin(req: NextRequest): string | undefined {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (!host) return undefined;
    const proto =
        req.headers.get("x-forwarded-proto") ??
        (host.startsWith("localhost") || host.startsWith("127.0.0.1")
            ? "http"
            : "https");
    return `${proto}://${host}`;
}

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const limited = await checkRateLimit(
        `pay-links-patch:${getClientKey(req)}`,
        LIMIT,
        WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many updates. Please wait a moment.");
    }

    const gate = await requirePlanTier(req, "pro", {
        requireAuth: true,
        requiredFeature: "live_payment_links",
        requiredPermission: "create_invoices",
    });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to update payment links." },
            { status: 401, headers: { "Cache-Control": "no-store" } }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            { ok: false, error: "Signed-in account changed. Please refresh." },
            { status: 409, headers: { "Cache-Control": "no-store" } }
        );
    }

    const parsed = await parseJsonBody(req, PatchLinkSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    // Disabling/re-enabling a live link requires the same delete_invoices permission as DELETE.
    if (parsed.data.isActive !== undefined) {
        const revokeGate = await requirePlanTier(req, "pro", {
            requireAuth: true,
            requiredFeature: "live_payment_links",
            requiredPermission: "delete_invoices",
        });
        if (!revokeGate.ok) return revokeGate.response;
    }

    const { slug } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const result = await updateWorkspacePaymentLink({
        workspaceOwnerId,
        slug,
        paymentStatus: parsed.data.paymentStatus,
        paidAmount: parsed.data.paidAmount,
        isActive: parsed.data.isActive,
        origin: resolveRequestOrigin(req),
    });

    if (!result.ok) {
        return NextResponse.json(
            { ok: false, error: result.error },
            { status: result.status, headers: { "Cache-Control": "no-store" } }
        );
    }

    void recordAuditLog({
        workspaceOwnerId,
        actorUserId: userId,
        actorRole: gate.entitlement.workspaceRole,
        action: "payment_link.status_updated",
        resource: `/api/pro/payment-links/${slug}`,
        status: "allowed",
        req,
        metadata: {
            invoiceNumber: result.link.invoiceNumber,
            paymentStatus: result.link.paymentStatus,
            isActive: result.link.isActive,
        },
    });

    return NextResponse.json(
        { ok: true, link: result.link },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function DELETE(
    req: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const limited = await checkRateLimit(
        `pay-links-del:${getClientKey(req)}`,
        LIMIT,
        WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many requests. Please wait a moment.");
    }

    const gate = await requirePlanTier(req, "pro", {
        requireAuth: true,
        allowGrace: true,
        requiredFeature: "live_payment_links",
        requiredPermission: "delete_invoices",
    });

    // Even if Pro expired, an authenticated workspace owner must always be able
    // to revoke their own publicly readable payment link.
    let userId: string | undefined;
    let workspaceOwnerId: string | undefined;
    let actorRole = "owner";

    if (gate.ok) {
        userId = gate.entitlement.user?.id;
        workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
        actorRole = gate.entitlement.workspaceRole;
    } else if (gate.response.status === 403) {
        const sessionUser = await getSessionUserFromRequest(req);
        if (!sessionUser) return gate.response;
        userId = sessionUser.id;
        workspaceOwnerId = sessionUser.id;
    } else {
        return gate.response;
    }

    if (!userId || !workspaceOwnerId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to revoke payment links." },
            { status: 401, headers: { "Cache-Control": "no-store" } }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            { ok: false, error: "Signed-in account changed. Please refresh." },
            { status: 409, headers: { "Cache-Control": "no-store" } }
        );
    }

    const { slug } = await context.params;
    const result = await revokeWorkspacePaymentLink({ workspaceOwnerId, slug });

    if (!result.ok) {
        return NextResponse.json(
            { ok: false, error: result.error },
            { status: result.status, headers: { "Cache-Control": "no-store" } }
        );
    }

    void recordAuditLog({
        workspaceOwnerId,
        actorUserId: userId,
        actorRole,
        action: "payment_link.revoked",
        resource: `/api/pro/payment-links/${slug}`,
        status: "allowed",
        req,
    });

    return NextResponse.json(
        { ok: true },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}
