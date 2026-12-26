import { NextRequest, NextResponse } from "next/server";

import { listAuditLogsForWorkspace, recordAuditLog } from "@/lib/server/auditLog";
import { hashIpForLog } from "@/lib/server/fieldEncryption";
import { emitSecurityAlert } from "@/lib/server/securityAlert";
import { listPaymentOrdersForUser } from "@/lib/server/paymentStore";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { resolveRequestEntitlement } from "@/lib/server/requirePlan";
import { listTeamMembersForOwner } from "@/lib/server/teamStore";
import { getWorkspaceSettings } from "@/lib/server/workspaceSettingsStore";
import { MAX_TEAM_SEATS } from "@/lib/team";

export const runtime = "nodejs";

const IP_LIMIT = 40;
const USER_LIMIT = 30;
const WINDOW_MS = 60_000;

/**
 * GET /api/admin/overview
 * Unified, plan-aware Admin Console payload.
 * Strictly blocked (403) for non-admin Team Users (`portalRole === 'user'`).
 */
export async function GET(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `admin-overview:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) return rateLimitResponse(ipLimit);

    const entitlement = await resolveRequestEntitlement(req);
    if (!entitlement.authenticated || !entitlement.user) {
        return NextResponse.json(
            { ok: false, error: "Sign in as a Workspace Admin to view this dashboard." },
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
            key: `admin-overview:user:${entitlement.user.id}`,
            limit: USER_LIMIT,
            windowMs: WINDOW_MS,
        },
    ]);
    if (!userLimit.allowed) return rateLimitResponse(userLimit);

    if (entitlement.portalRole !== "admin" || !entitlement.canManageBilling) {
        void recordAuditLog({
            workspaceOwnerId: entitlement.workspaceOwnerId ?? entitlement.user.id,
            actorUserId: entitlement.user.id,
            actorRole: entitlement.workspaceRole,
            action: "admin.overview_denied",
            resource: "/api/admin/overview",
            status: "denied",
            req,
        });
        void emitSecurityAlert({
            code: "ADMIN_OVERVIEW_DENIED",
            severity: "medium",
            message: "Non-admin user attempted to access /api/admin/overview.",
            route: "/api/admin/overview",
            actorUserId: entitlement.user.id,
            ipHash: hashIpForLog(ip),
        });
        return NextResponse.json(
            {
                ok: false,
                code: "ADMIN_ONLY",
                error: "Admin Console and Billing are restricted to your Workspace Admin.",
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

    const ownerId = entitlement.user.id;
    const isAgency = entitlement.tier === "agency";

    const [settingsRes, ordersRes, auditRes, teamRes] = await Promise.all([
        getWorkspaceSettings(ownerId),
        listPaymentOrdersForUser(ownerId),
        listAuditLogsForWorkspace(ownerId, 20),
        isAgency ? listTeamMembersForOwner(ownerId) : Promise.resolve(null),
    ]);

    const teamMembers =
        teamRes && teamRes.ok ? teamRes.members : [];
    const recentOrders =
        ordersRes.ok ? ordersRes.orders.slice(0, 10) : [];

    void recordAuditLog({
        workspaceOwnerId: ownerId,
        actorUserId: entitlement.user.id,
        actorRole: entitlement.workspaceRole,
        action: "admin.overview_accessed",
        resource: "/api/admin/overview",
        status: "allowed",
        req,
    });

    return NextResponse.json(
        {
            ok: true,
            admin: {
                id: entitlement.user.id,
                email: entitlement.user.email,
                name: entitlement.user.name,
                portalRole: entitlement.portalRole,
                workspaceRole: entitlement.workspaceRole,
            },
            subscription: {
                plan: entitlement.plan,
                tier: entitlement.tier,
                capabilities: entitlement.capabilities,
                source: entitlement.source,
                licenseKeyMasked: entitlement.licenseKeyMasked,
                boundEmail: entitlement.boundEmail,
                expiresAt: entitlement.expiresAt,
                gracePeriodEndsAt: entitlement.gracePeriodEndsAt,
                daysRemaining: entitlement.daysRemaining,
                graceDaysRemaining: entitlement.graceDaysRemaining,
                isLifetime: entitlement.isLifetime,
                subscriptionState: entitlement.subscriptionState,
                isReadOnlyGrace: entitlement.isReadOnlyGrace,
                cancelAtPeriodEnd: entitlement.cancelAtPeriodEnd,
                cancelledAt: entitlement.cancelledAt,
                cancelReason: entitlement.cancelReason,
            },
            settings: settingsRes.settings,
            settingsPersisted: settingsRes.persisted,
            orders: recentOrders,
            ordersUnavailable: !ordersRes.ok,
            auditLogs: auditRes.logs,
            auditLogsUnavailable: Boolean(auditRes.unavailable),
            teamUnavailable: Boolean(isAgency && teamRes && !teamRes.ok),
            team: isAgency
                ? {
                      enabled: true,
                      maxSeats: MAX_TEAM_SEATS,
                      activeCount: teamMembers.filter((m) => m.status === "active")
                          .length,
                      invitedCount: teamMembers.filter((m) => m.status === "invited")
                          .length,
                      totalCount: teamMembers.length,
                  }
                : {
                      enabled: false,
                      maxSeats: 0,
                      activeCount: 0,
                      invitedCount: 0,
                      totalCount: 0,
                  },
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
