import { NextRequest, NextResponse } from "next/server";

import { BrandProfileCreateSchema } from "@/lib/schemas";
import { createBrandForUser, listBrandsForUser } from "@/lib/server/brandStore";
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

const BRANDS_READ_LIMIT = 60;
const BRANDS_WRITE_LIMIT = 20;
const BRANDS_WINDOW_MS = 60_000;
const MAX_BRAND_BODY_BYTES = 1024 * 1024;

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `agency-brands-get:${getClientKey(req)}`,
        BRANDS_READ_LIMIT,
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

    const gate = await requirePlanTier(req, "agency", { requireAuth: true, allowGrace: true, requiredFeature: "multi_brand", requiredPermission: "view_invoices" });
    if (!gate.ok) return gate.response;

    const userId = gate.entitlement.user?.id;
    if (!userId) {
        return NextResponse.json(
            { ok: false, error: "Sign in with Google to manage Brands." },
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

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await listBrandsForUser(workspaceOwnerId);
    if (!res.ok) {
        return NextResponse.json(
            { ok: false, error: res.error },
            { status: res.unavailable ? 503 : 500 }
        );
    }

    return NextResponse.json(
        { ok: true, userId, brands: res.brands },
        { status: 200, headers: { "Cache-Control": "no-store" } }
    );
}

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `agency-brands-post:${getClientKey(req)}`,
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
            { ok: false, error: "Sign in with Google to manage Brands." },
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
        BrandProfileCreateSchema,
        MAX_BRAND_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    const workspaceOwnerId = gate.entitlement.workspaceOwnerId ?? userId;
    const res = await createBrandForUser(workspaceOwnerId, parsed.data);
    if (!res.ok) {
        const status = res.badRequest ? 400 : res.unavailable ? 503 : 500;
        return NextResponse.json({ ok: false, error: res.error }, { status });
    }

    return NextResponse.json(
        { ok: true, userId, brand: res.brand },
        { status: 201, headers: { "Cache-Control": "no-store" } }
    );
}
