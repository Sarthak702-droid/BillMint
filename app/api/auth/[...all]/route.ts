import { NextRequest } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/lib/auth";
import {
    buildRateLimitHeaders,
    checkRateLimit,
    getClientKey,
    rateLimitResponse,
} from "@/lib/server/rateLimit";

const AUTH_GET_LIMIT = 120;
const AUTH_POST_LIMIT = 30;
const AUTH_WINDOW_MS = 60_000;

const handlers = toNextJsHandler(auth);

function attachHeaders(response: Response, headers: Record<string, string>): Response {
    const nextHeaders = new Headers(response.headers);
    for (const [k, v] of Object.entries(headers)) {
        nextHeaders.set(k, v);
    }
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: nextHeaders,
    });
}

export async function GET(req: NextRequest) {
    const limited = await checkRateLimit(
        `auth-get:${getClientKey(req)}`,
        AUTH_GET_LIMIT,
        AUTH_WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many auth session requests. Please wait a moment."
        );
    }
    const res = await handlers.GET(req);
    return attachHeaders(res, buildRateLimitHeaders(limited));
}

export async function POST(req: NextRequest) {
    const limited = await checkRateLimit(
        `auth-post:${getClientKey(req)}`,
        AUTH_POST_LIMIT,
        AUTH_WINDOW_MS
    );
    if (!limited.allowed) {
        return rateLimitResponse(
            limited,
            "Too many sign-in attempts. Please wait a minute and try again."
        );
    }
    const res = await handlers.POST(req);
    return attachHeaders(res, buildRateLimitHeaders(limited));
}
