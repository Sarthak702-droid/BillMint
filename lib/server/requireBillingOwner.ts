import { NextRequest, NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/server/auditLog";
import {
    resolveRequestEntitlement,
    type SessionUserSummary,
} from "@/lib/server/requirePlan";

export type BillingOwnerGuard =
    | { ok: true; user: SessionUserSummary }
    | { ok: false; response: NextResponse };

/**
 * Enforces that only the authenticated Workspace Admin (billing owner)
 * can initiate checkouts, verify payments, or view billing order history.
 * Invited Team Users (`portalRole === "user"`) strictly receive 403 Forbidden.
 */
export async function requireBillingOwner(
    req: NextRequest,
    unauthMessage: string,
    extraHeaders?: Record<string, string>
): Promise<BillingOwnerGuard> {
    const entitlement = await resolveRequestEntitlement(req);

    if (!entitlement.authenticated || !entitlement.user) {
        return {
            ok: false,
            response: NextResponse.json(
                { ok: false, error: unauthMessage },
                {
                    status: 401,
                    headers: { "Cache-Control": "no-store", ...(extraHeaders ?? {}) },
                }
            ),
        };
    }

    if (!entitlement.canManageBilling || entitlement.portalRole !== "admin") {
        void recordAuditLog({
            workspaceOwnerId: entitlement.workspaceOwnerId ?? entitlement.user.id,
            actorUserId: entitlement.user.id,
            actorRole: entitlement.workspaceRole,
            action: "billing.access_denied",
            resource: req.nextUrl.pathname,
            status: "denied",
            req,
        });
        return {
            ok: false,
            response: NextResponse.json(
                {
                    ok: false,
                    code: "BILLING_ADMIN_ONLY",
                    error: "Billing and payments are restricted to your Workspace Admin.",
                },
                {
                    status: 403,
                    headers: { "Cache-Control": "no-store", ...(extraHeaders ?? {}) },
                }
            ),
        };
    }

    return { ok: true, user: entitlement.user };
}
