export const runtime = "nodejs";
export const maxDuration = 60;

import { NextRequest } from "next/server";

// Rate limiting
import { checkRateLimit, getClientKey, rateLimitResponse } from "@/lib/server/rateLimit";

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
        return rateLimitResponse(limited, "Too many PDF requests. Please wait a moment and try again.");
    }

    const result = await generatePdfService(req);
    return result;
}
