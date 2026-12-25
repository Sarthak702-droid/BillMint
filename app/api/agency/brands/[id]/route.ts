import { NextRequest, NextResponse } from "next/server";

import { BrandProfileUpdateSchema } from "@/lib/schemas";
import { deleteBrandForUser, updateBrandForUser } from "@/lib/server/brandStore";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

const BRANDS_WRITE_LIMIT = 30;
const BRANDS_WINDOW_MS = 60_000;
const MAX_BRAND_BODY_BYTES = 1024 * 1024;

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `agency-brands-patch:${getClientKey(req)}`,
        BRANDS_WRITE_LIMIT,
        BRANDS_WINDOW_MS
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

    const gate = await requirePlanTier(req, "agency", { requireAuth: true, requiredFeature: "multi_brand", requiredPermission: "manage_brands" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to update Brands." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            { ok: false, error: "Signed-in account changed. Reload Brands." },
            { status: 409 }
        );
    }

    const parsed = await parseJsonBody(
        req,
        BrandProfileUpdateSchema,
        MAX_BRAND_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const { id } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await updateBrandForUser(workspaceOwnerId, id, parsed.data);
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
        { ok: true, userId, brand: res.brand },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function DELETE(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const limited = await checkRateLimit(
        `agency-brands-delete:${getClientKey(req)}`,
        BRANDS_WRITE_LIMIT,
        BRANDS_WINDOW_MS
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

    const gate = await requirePlanTier(req, "agency", { requireAuth: true, requiredFeature: "multi_brand", requiredPermission: "manage_brands" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to delete Brands." },
            { status: 401 }
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== userId) {
        return NextResponse.json(
            { ok: false, error: "Signed-in account changed. Reload Brands." },
            { status: 409 }
        );
    }

    const { id } = await context.params;
    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await deleteBrandForUser(workspaceOwnerId, id);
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
