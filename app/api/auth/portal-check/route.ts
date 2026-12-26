import { NextRequest, NextResponse } from "next/server";

import { PortalCheckSchema } from "@/lib/schemas";
import { PRIVACY_NOTICE_VERSION } from "@/lib/legal";
import { recordAuditLog } from "@/lib/server/auditLog";
import { recordConsentLog } from "@/lib/server/consentStore";
import { hashIpForLog } from "@/lib/server/fieldEncryption";
import { emitSecurityAlert } from "@/lib/server/securityAlert";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";
import { parseJsonBody } from "@/lib/server/validateRequest";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 2 * 1024;
const IP_LIMIT = 40;
const USER_LIMIT = 30;
const WINDOW_MS = 60_000;

/**
 * Verifies the user's selected login portal hint ("admin" vs "user") against
 * their REAL database role. Client input can NEVER elevate privileges.
 */
export async function POST(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `portal-check:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(ipLimit, "Too many portal checks. Please wait.");
    }

    const entitlement = await resolveRequestEntitlement(req);
    if (!entitlement.authenticated || !entitlement.user) {
        return NextResponse.json(
            { ok: false, error: "Sign in first to verify your workspace role." },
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
            key: `portal-check:user:${entitlement.user.id}`,
            limit: USER_LIMIT,
            windowMs: WINDOW_MS,
        },
    ]);
    if (!userLimit.allowed) {
        return rateLimitResponse(userLimit);
    }
    const effectiveLimit =
        userLimit.remaining < ipLimit.remaining ? userLimit : ipLimit;

    const parsed = await parseJsonBody(req, PortalCheckSchema, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;

    const requestedPortal = parsed.data.portal;
    const actualPortal = entitlement.portalRole;
    const roleMismatch = requestedPortal !== actualPortal;

    // Strict RBAC: Admin hint on a team-member account is denied escalation.
    if (requestedPortal === "admin" && actualPortal === "user") {
        void recordAuditLog({
            workspaceOwnerId: entitlement.workspaceOwnerId ?? entitlement.user.id,
            actorUserId: entitlement.user.id,
            actorRole: entitlement.workspaceRole,
            action: "auth.portal_escalation_blocked",
            resource: "/api/auth/portal-check",
            status: "denied",
            req,
            metadata: { requestedPortal, actualPortal },
        });
        void emitSecurityAlert({
            code: "PORTAL_ESCALATION_BLOCKED",
            severity: "medium",
            message: "Team user attempted to enter Admin portal.",
            route: "/api/auth/portal-check",
            actorUserId: entitlement.user.id,
            ipHash: hashIpForLog(ip),
        });

        return NextResponse.json(
            {
                ok: true,
                verified: false,
                roleMismatch: true,
                requestedPortal,
                actualPortal,
                workspaceRole: entitlement.workspaceRole,
                tier: entitlement.tier,
                redirectTo: "/invoices",
                message:
                    "This account is registered as a Team User (no Admin/Billing access). Redirecting you safely to your workspace.",
            },
            {
                status: 200,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(effectiveLimit),
                },
            }
        );
    }

    void recordAuditLog({
        workspaceOwnerId: entitlement.workspaceOwnerId ?? entitlement.user.id,
        actorUserId: entitlement.user.id,
        actorRole: entitlement.workspaceRole,
        action: "auth.portal_verified",
        resource: "/api/auth/portal-check",
        status: "allowed",
        req,
        metadata: { requestedPortal, actualPortal, roleMismatch },
    });
    void recordConsentLog({
        userId: entitlement.user.id,
        email: entitlement.user.email,
        purpose: "account_auth",
        action: "granted",
        accepted: true,
        noticeVersion: PRIVACY_NOTICE_VERSION,
        source: "portal_check",
        req,
    });

    const redirectTo = actualPortal === "admin" ? "/admin" : "/invoices";

    return NextResponse.json(
        {
            ok: true,
            verified: true,
            roleMismatch,
            requestedPortal,
            actualPortal,
            workspaceRole: entitlement.workspaceRole,
            tier: entitlement.tier,
            plan: entitlement.plan,
            isTeamMember: entitlement.isTeamMember,
            subscriptionState: entitlement.subscriptionState,
            redirectTo,
            message:
                requestedPortal === "user" && actualPortal === "admin"
                    ? "Verified as Workspace Admin. Opening your workspace — you can switch to Admin Panel anytime."
                    : actualPortal === "admin"
                      ? "Verified as Workspace Admin."
                      : "Verified as Team User.",
        },
        {
            status: 200,
            headers: {
                "Cache-Control": "no-store",
                ...buildRateLimitHeaders(effectiveLimit),
            },
        }
    );
}
