export const runtime = "nodejs";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/server/auditLog";
import { checkRateLimit, getClientKey, rateLimitResponse } from "@/lib/server/rateLimit";
import { requirePlanTier } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";
import {
    CaPackRequestSchema,
    generateCaPackService,
    MAX_CA_PACK_BODY_BYTES,
    MAX_CA_PACK_INVOICES,
} from "@/services/invoice/server/caPackService";

const CA_PACK_RATE_LIMIT = 10;
const CA_PACK_RATE_WINDOW_MS = 60_000;

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `ca-pack:${getClientKey(req)}`,
        CA_PACK_RATE_LIMIT,
        CA_PACK_RATE_WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many CA Pack requests. Please wait a moment and try again."
        );
    }

    // Monthly CA GST Zip Pack (PDFs + GSTR-ready CSV) is strictly Pro / Agency.
    // Supports both authenticated DB subscriptions and valid license-key headers.
    const gate = await requirePlanTier(req, "pro", {
        requireAuth: false,
        allowGrace: true,
        requiredFeature: "ca_pack",
        requiredPermission: "export_ca_pack",
    });
    if (!gate.ok) {
        return gate.response;
    }

    const parsed = await parseJsonBody(
        req,
        CaPackRequestSchema,
        MAX_CA_PACK_BODY_BYTES
    );
    if (!parsed.ok) return parsed.response;

    if (parsed.data.invoices.length > MAX_CA_PACK_INVOICES) {
        return NextResponse.json(
            {
                error: `A CA Zip Pack can include up to ${MAX_CA_PACK_INVOICES} invoices per download.`,
            },
            { status: 400 }
        );
    }

    const response = await generateCaPackService(req, parsed.data);
    if (response.ok && gate.entitlement.user) {
        void recordAuditLog({
            workspaceOwnerId:
                gate.entitlement.workspaceOwnerId ?? gate.entitlement.user.id,
            actorUserId: gate.entitlement.user.id,
            actorRole: gate.entitlement.workspaceRole,
            action: "export.ca_pack_downloaded",
            resource: "/api/pro/ca-pack",
            status: "allowed",
            req,
            metadata: { invoiceCount: parsed.data.invoices.length },
        });
    }
    return response;
}
