export const runtime = "nodejs";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";

// Rate limiting
import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";

// Services
import { generatePdfService } from "@/services/invoice/server/generatePdfService";

const PDF_RATE_LIMIT = 20;
const PDF_RATE_WINDOW_MS = 60_000;

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `generate-pdf:${getClientKey(req)}`,
        PDF_RATE_LIMIT,
        PDF_RATE_WINDOW_MS
    );
    if (!limited.allowed) {
        return NextResponse.json(
            { error: "Too many PDF requests. Please wait a moment and try again." },
            {
                status: 429,
                headers: { "Retry-After": String(limited.retryAfterSeconds) },
            }
        );
    }

    const result = await generatePdfService(req);
    return result;
}
