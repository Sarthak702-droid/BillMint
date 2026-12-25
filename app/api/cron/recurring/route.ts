import crypto from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";

import { runDueRecurringCron } from "@/lib/server/recurringStore";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_CRON_HOPS = 60;
const MAX_IN_REQUEST_PASSES = 6;
const CRON_SOFT_DRAIN_MS = 42_000;

function isAuthorizedCron(req: NextRequest): {
    configured: boolean;
    authorized: boolean;
    secret: string | null;
} {
    const secret = process.env.CRON_SECRET?.trim() ?? null;
    if (!secret) {
        return { configured: false, authorized: false, secret: null };
    }
    const authHeader = req.headers.get("authorization") ?? "";
    const expected = `Bearer ${secret}`;
    const suppliedBuf = crypto.createHash("sha256").update(authHeader, "utf8").digest();
    const expectedBuf = crypto.createHash("sha256").update(expected, "utf8").digest();
    return {
        configured: true,
        authorized: crypto.timingSafeEqual(suppliedBuf, expectedBuf),
        secret,
    };
}

function resolveCronBaseUrl(req: NextRequest): string | null {
    const configured = process.env.CRON_BASE_URL?.trim();
    if (configured) return configured.replace(/\/+$/, "");
    const origin = req.nextUrl.origin;
    if (origin && origin !== "null" && /^https?:\/\//i.test(origin)) {
        return origin.replace(/\/+$/, "");
    }
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (siteUrl && /^https?:\/\//i.test(siteUrl)) {
        return siteUrl.replace(/\/+$/, "");
    }
    const vercelUrl = process.env.VERCEL_URL?.trim();
    if (vercelUrl) {
        return `https://${vercelUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
    }
    return null;
}

async function handleCron(req: NextRequest) {
    const auth = isAuthorizedCron(req);
    if (!auth.configured || !auth.secret) {
        return NextResponse.json(
            { ok: false, error: "CRON_SECRET is not configured on this server." },
            { status: 503 }
        );
    }
    if (!auth.authorized) {
        return NextResponse.json(
            { ok: false, error: "Unauthorized cron invocation." },
            { status: 401 }
        );
    }

    const hopRaw = Number(req.headers.get("x-billmint-cron-hop") ?? "0");
    const hop = Number.isFinite(hopRaw) && hopRaw >= 0 ? Math.trunc(hopRaw) : 0;
    const noContinue = req.nextUrl.searchParams.get("noContinue") === "1";

    const hardDeadlineMs = Date.now() + CRON_SOFT_DRAIN_MS;
    const firstPass = await runDueRecurringCron(undefined, {
        deadlineMs: hardDeadlineMs,
    });
    if (!firstPass.ok) {
        return NextResponse.json(
            { ok: false, error: firstPass.error },
            { status: firstPass.unavailable ? 503 : 500 }
        );
    }

    let res = firstPass;
    let passes = 1;
    while (
        res.hasMoreWork &&
        !noContinue &&
        passes < MAX_IN_REQUEST_PASSES &&
        Date.now() < hardDeadlineMs - 2_000
    ) {
        const nextPass = await runDueRecurringCron(res.runDate, {
            deadlineMs: hardDeadlineMs,
        });
        if (!nextPass.ok) {
            console.error(
                "[billmint:recurring-cron] in-request drain pass error:",
                nextPass.error
            );
            break;
        }
        passes += 1;
        res = {
            ...nextPass,
            scanned: res.scanned + nextPass.scanned,
            generated: res.generated + nextPass.generated,
            emailsSent: res.emailsSent + nextPass.emailsSent,
            emailsFailed: res.emailsFailed + nextPass.emailsFailed,
            emailsRetried: res.emailsRetried + nextPass.emailsRetried,
            skippedNotPro: res.skippedNotPro + nextPass.skippedNotPro,
            errors: res.errors + nextPass.errors,
            generatedInvoices: [
                ...res.generatedInvoices,
                ...nextPass.generatedInvoices,
            ],
        };
    }

    let continuationScheduled = false;
    if (res.hasMoreWork && hop < MAX_CRON_HOPS && !noContinue) {
        const baseUrl = resolveCronBaseUrl(req);
        if (baseUrl) {
            continuationScheduled = true;
            const secret = auth.secret;
            after(async () => {
                const headers: Record<string, string> = {
                    Authorization: `Bearer ${secret}`,
                    "x-billmint-cron-hop": String(hop + 1),
                };
                const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
                if (bypassSecret) {
                    headers["x-vercel-protection-bypass"] = bypassSecret;
                }
                try {
                    const contRes = await fetch(`${baseUrl}/api/cron/recurring`, {
                        method: "POST",
                        headers,
                    });
                    if (!contRes.ok) {
                        const body = await contRes.text().catch(() => "");
                        console.error(
                            `[billmint:recurring-cron] continuation rejected (${contRes.status}):`,
                            body.slice(0, 300)
                        );
                    }
                } catch (err) {
                    console.error(
                        "[billmint:recurring-cron] continuation dispatch error:",
                        err instanceof Error ? err.message : String(err)
                    );
                }
            });
        }
    }

    return NextResponse.json(
        {
            ...res,
            passes,
            hop,
            continuationScheduled,
        },
        {
            status: 200,
            headers: { "Cache-Control": "no-store" },
        }
    );
}

export async function GET(req: NextRequest) {
    return handleCron(req);
}

export async function POST(req: NextRequest) {
    return handleCron(req);
}
