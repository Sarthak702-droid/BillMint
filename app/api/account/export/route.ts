import JSZip from "jszip";
import { NextRequest, NextResponse } from "next/server";

import { exportAccountData } from "@/lib/server/accountDataStore";
import { recordAuditLog } from "@/lib/server/auditLog";
import {
    buildRateLimitHeaders,
    checkCompositeRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";
import { getSessionUserFromRequest } from "@/lib/server/requirePlan";

export const runtime = "nodejs";
export const maxDuration = 30;

const IP_LIMIT = 15;
const USER_LIMIT = 10;
const WINDOW_MS = 10 * 60_000; // 10 minutes

/**
 * GET /api/account/export?format=json|zip
 * DPDP Rules, 2025 Rule 11 — Right to Access & Data Portability.
 * Available to ALL authenticated users (Free, Pro, Agency, Grace, and Team Users).
 * Never paywalled.
 */
export async function GET(req: NextRequest) {
    const ip = getClientKey(req);
    const ipLimit = await checkCompositeRateLimit([
        { key: `acct-export:ip:${ip}`, limit: IP_LIMIT, windowMs: WINDOW_MS },
    ]);
    if (!ipLimit.allowed) {
        return rateLimitResponse(
            ipLimit,
            "Too many data export requests. Please try again in a few minutes."
        );
    }

    const user = await getSessionUserFromRequest(req);
    if (!user) {
        return NextResponse.json(
            { ok: false, error: "Sign in to export your account data." },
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
            key: `acct-export:user:${user.id}`,
            limit: USER_LIMIT,
            windowMs: WINDOW_MS,
        },
    ]);
    if (!userLimit.allowed) {
        return rateLimitResponse(
            userLimit,
            "Too many data export requests. Please try again in a few minutes."
        );
    }

    const expectedUserId = req.headers.get("x-billmint-user-id")?.trim();
    if (expectedUserId && expectedUserId !== user.id) {
        return NextResponse.json(
            {
                ok: false,
                error: "Signed-in account changed. Please refresh before exporting.",
            },
            { status: 409, headers: { "Cache-Control": "no-store" } }
        );
    }

    const format = req.nextUrl.searchParams.get("format") === "zip" ? "zip" : "json";
    const result = await exportAccountData(user);

    if (!result.ok) {
        void recordAuditLog({
            workspaceOwnerId: user.id,
            actorUserId: user.id,
            actorRole: "user",
            action: "account.data_export_failed",
            resource: "/api/account/export",
            status: "failed",
            req,
            metadata: { format, unavailable: Boolean(result.unavailable) },
        });
        return NextResponse.json(
            { ok: false, error: result.error },
            {
                status: result.unavailable ? 503 : 500,
                headers: {
                    "Cache-Control": "no-store",
                    ...buildRateLimitHeaders(userLimit),
                },
            }
        );
    }

    void recordAuditLog({
        workspaceOwnerId: user.id,
        actorUserId: user.id,
        actorRole: "user",
        action: "account.data_exported",
        resource: "/api/account/export",
        status: "allowed",
        req,
        metadata: {
            format,
            invoiceCount: result.bundle.data.cloudInvoices.length,
            brandCount: result.bundle.data.brandProfiles.length,
            orderCount: result.bundle.data.paymentOrders.length,
        },
    });

    const dateStamp = new Date().toISOString().slice(0, 10);

    if (format === "zip") {
        const zip = new JSZip();
        zip.file(
            "README.txt",
            [
                "BillMint Account Data Export (DPDP Rules, 2025 — Rule 11)",
                `Exported At: ${result.bundle.exportedAt}`,
                `Privacy Notice Version: ${result.bundle.noticeVersion}`,
                "",
                "Files included:",
                "- account-summary.json   Account profile & retention notes",
                "- cloud-invoices.json    Synced invoices",
                "- sync-snapshot.json     Business profile & address books",
                "- recurring.json         Recurring schedules & email outbox",
                "- reminders.json         Reminder settings & logs",
                "- brands-workspace.json  Brand profiles, workspace settings, team, support tickets",
                "- billing-orders.json    Razorpay billing orders & masked licenses",
                "- consent-logs.json      Verifiable consent history",
                "- audit-logs.json        Security & RBAC audit log entries",
                "",
                "Note: Free-tier browser-only invoices stored in IndexedDB are kept solely",
                "on your device and are not sent to BillMint servers.",
            ].join("\n")
        );
        zip.file(
            "account-summary.json",
            JSON.stringify(
                {
                    schemaVersion: result.bundle.schemaVersion,
                    noticeVersion: result.bundle.noticeVersion,
                    exportedAt: result.bundle.exportedAt,
                    account: result.bundle.account,
                    retentionNotice: result.bundle.retentionNotice,
                    unavailableTables: result.bundle.unavailableTables,
                    waitlistSignups: result.bundle.data.waitlistSignups,
                },
                null,
                2
            )
        );
        zip.file(
            "cloud-invoices.json",
            JSON.stringify(result.bundle.data.cloudInvoices, null, 2)
        );
        zip.file(
            "sync-snapshot.json",
            JSON.stringify(result.bundle.data.cloudSyncSnapshot, null, 2)
        );
        zip.file(
            "recurring.json",
            JSON.stringify(
                {
                    schedules: result.bundle.data.recurringSchedules,
                    outbox: result.bundle.data.recurringEmailOutbox,
                },
                null,
                2
            )
        );
        zip.file(
            "reminders.json",
            JSON.stringify(
                {
                    settings: result.bundle.data.reminderSettings,
                    logs: result.bundle.data.reminderLogs,
                },
                null,
                2
            )
        );
        zip.file(
            "brands-workspace.json",
            JSON.stringify(
                {
                    brandProfiles: result.bundle.data.brandProfiles,
                    workspaceSettings: result.bundle.data.workspaceSettings,
                    teamMembers: result.bundle.data.teamMembers,
                    prioritySupportTickets: result.bundle.data.prioritySupportTickets,
                },
                null,
                2
            )
        );
        zip.file(
            "billing-orders.json",
            JSON.stringify(
                {
                    licenses: result.bundle.data.licenses,
                    paymentOrders: result.bundle.data.paymentOrders,
                },
                null,
                2
            )
        );
        zip.file(
            "consent-logs.json",
            JSON.stringify(result.bundle.data.consentLogs, null, 2)
        );
        zip.file(
            "audit-logs.json",
            JSON.stringify(result.bundle.data.auditLogs, null, 2)
        );

        const buffer = await zip.generateAsync({
            type: "nodebuffer",
            compression: "DEFLATE",
            compressionOptions: { level: 6 },
        });

        return new NextResponse(new Uint8Array(buffer), {
            status: 200,
            headers: {
                "Content-Type": "application/zip",
                "Content-Disposition": `attachment; filename="billmint-data-export-${dateStamp}.zip"`,
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
                ...buildRateLimitHeaders(userLimit),
            },
        });
    }

    return new NextResponse(JSON.stringify(result.bundle, null, 2), {
        status: 200,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="billmint-data-export-${dateStamp}.json"`,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            ...buildRateLimitHeaders(userLimit),
        },
    });
}
