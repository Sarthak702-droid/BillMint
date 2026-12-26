import { NextRequest } from "next/server";

// Rate limiting
import { recordAuditLog } from "@/lib/server/auditLog";
import { checkRateLimit, getClientKey, rateLimitResponse } from "@/lib/server/rateLimit";
import { getSessionUserFromRequest } from "@/lib/server/requirePlan";

// Services
import { exportInvoiceService } from "@/services/invoice/server/exportInvoiceService";

const EXPORT_RATE_LIMIT = 30;
const EXPORT_RATE_WINDOW_MS = 60_000;

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `export:${getClientKey(req)}`,
        EXPORT_RATE_LIMIT,
        EXPORT_RATE_WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(limited, "Too many export requests. Please try again shortly.");
    }

    const result = await exportInvoiceService(req);
    if (result.ok) {
        const user = await getSessionUserFromRequest(req);
        if (user) {
            void recordAuditLog({
                workspaceOwnerId: user.id,
                actorUserId: user.id,
                actorRole: "user",
                action: "export.invoice_data_downloaded",
                resource: "/api/invoice/export",
                status: "allowed",
                req,
            });
        }
    }
    return result;
}
