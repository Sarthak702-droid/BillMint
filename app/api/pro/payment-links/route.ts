export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { StoredInvoiceSchema } from "@/lib/schemas";
import { recordAuditLog } from "@/lib/server/auditLog";
import {
    listWorkspacePaymentLinks,
    upsertInvoicePaymentLink,
} from "@/lib/server/paymentLinkStore";
import {
    checkRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { getSessionUserFromRequest, requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";
import type { InvoiceType } from "@/types";

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2MB (covers embedded logo/signature)
const LIST_LIMIT = 60;
const WRITE_LIMIT = 30;
const WINDOW_MS = 60_000;

const CreatePaymentLinkSchema = z.object({
    invoice: StoredInvoiceSchema,
    paymentStatus: z.enum(["unpaid", "partial", "paid", "draft"]).optional(),
    paidAmount: z.number().finite().min(0).max(1_000_000_000).optional(),
});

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

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `pay-links-list:${getClientKey(req)}`,
        LIST_LIMIT,
        WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many requests. Please wait a moment.");
    }

    const gate = await requirePlanTier(req, "pro", {
        requireAuth: true,
        allowGrace: true,
        requiredFeature: "live_payment_links",
        requiredPermission: "view_invoices",
    });

    // Allow expired authenticated owners to list their own existing links so they
    // can revoke publicly readable URLs without renewing first.
    let userId: string | undefined;
    let workspaceOwnerId: string | undefined;
    if (gate.ok) {
        userId = gate.entitlement.user?.id;
        workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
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
            { ok: false, error: "Sign in with Google to view live payment links." },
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
    const result = await listWorkspacePaymentLinks(
        workspaceOwnerId,
        resolveRequestOrigin(req)
    );
    if (!result.ok) {
        return NextResponse.json(
            { ok: false, error: result.error },
            {
                status: result.unavailable ? 503 : 500,
                headers: { "Cache-Control": "no-store" },
            }
        );
    }

    return NextResponse.json(
        { ok: true, links: result.links },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `pay-links-write:${getClientKey(req)}`,
        WRITE_LIMIT,
        WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many live link requests. Please wait a moment."
        );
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
            { ok: false, error: "Sign in with Google to create live payment links." },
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

    const parsed = await parseJsonBody(req, CreatePaymentLinkSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const hideBranding = Boolean(gate.entitlement.capabilities.remove_watermark);

    const outcome = await upsertInvoicePaymentLink({
        workspaceOwnerId,
        actorUserId: userId,
        invoice: parsed.data.invoice as unknown as InvoiceType,
        paymentStatus: parsed.data.paymentStatus,
        paidAmount: parsed.data.paidAmount,
        hideBranding,
        origin: resolveRequestOrigin(req),
    });

    if (!outcome.ok) {
        return NextResponse.json(
            {
                ok: false,
                ...(outcome.code ? { code: outcome.code } : {}),
                error: outcome.error,
            },
            { status: outcome.status, headers: { "Cache-Control": "no-store" } }
        );
    }

    void recordAuditLog({
        workspaceOwnerId,
        actorUserId: userId,
        actorRole: gate.entitlement.workspaceRole,
        action: outcome.created
            ? "payment_link.created"
            : "payment_link.updated",
        resource: `/api/pro/payment-links/${outcome.link.slug}`,
        status: "allowed",
        req,
        metadata: {
            invoiceNumber: outcome.link.invoiceNumber,
            paymentStatus: outcome.link.paymentStatus,
            hideBranding,
        },
    });

    return NextResponse.json(
        { ok: true, created: outcome.created, link: outcome.link },
        {
            status: outcome.created ? 201 : 200,
            headers: { "Cache-Control": "no-store" },
        }
    );
}
