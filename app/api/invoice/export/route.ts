import { NextRequest, NextResponse } from "next/server";

// Rate limiting
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";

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
        return NextResponse.json(
            { error: "Too many export requests. Please try again shortly." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const result = await exportInvoiceService(req);
    return result;
}
