/**
 * Lightweight structured security alert emitter for DPDP Rule 7 (72-hour breach
 * notification) and CERT-In (6-hour cyber incident reporting) readiness.
 *
 * Emits structured JSON logs to stdout/stderr (captured by Vercel Log Drains /
 * SIEM) and optionally posts to `SECURITY_ALERT_WEBHOOK_URL` with zero PII.
 */

export type SecurityAlertSeverity = "low" | "medium" | "high" | "critical";

export type SecurityAlertEvent = {
    code: string;
    severity: SecurityAlertSeverity;
    message: string;
    route?: string;
    actorUserId?: string | null;
    ipHash?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
};

export async function emitSecurityAlert(
    event: SecurityAlertEvent
): Promise<void> {
    const payload = {
        tag: "billmint:security-alert",
        ts: new Date().toISOString(),
        severity: event.severity,
        code: event.code,
        message: event.message,
        route: event.route ?? null,
        actorUserId: event.actorUserId ?? null,
        ipHash: event.ipHash ?? null,
        metadata: event.metadata ?? {},
    };

    if (event.severity === "critical" || event.severity === "high") {
        console.error("[billmint:security-alert]", JSON.stringify(payload));
    } else {
        console.warn("[billmint:security-alert]", JSON.stringify(payload));
    }

    const webhookUrl = process.env.SECURITY_ALERT_WEBHOOK_URL?.trim();
    if (!webhookUrl) return;

    try {
        await fetch(webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                text: `[${event.severity.toUpperCase()}] BillMint ${event.code}: ${event.message}`,
                ...payload,
            }),
            signal: AbortSignal.timeout(2000),
            cache: "no-store",
        });
    } catch {
        // Alert webhook failures must never break user flows.
    }
}
