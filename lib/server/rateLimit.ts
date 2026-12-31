import { NextRequest, NextResponse } from "next/server";

type Bucket = { count: number; resetAt: number };

/**
 * In-memory fixed-window rate limiter.
 *
 * Single-process fallback used when Upstash Redis is not configured or
 * transiently unreachable. On multi-instance serverless deployments configure
 * `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` for distributed limits.
 */
const buckets = new Map<string, Bucket>();

/** Bounds memory use if a lot of distinct keys are seen. */
const MAX_TRACKED_KEYS = 10_000;

export type RateLimitResult = {
    allowed: boolean;
    limit: number;
    remaining: number;
    resetAt: number;
    retryAfterSeconds: number;
};

export type CompositeRateLimitCheck = {
    key: string;
    limit: number;
    windowMs: number;
};

export function rateLimit(
    key: string,
    limit: number,
    windowMs: number
): RateLimitResult {
    const now = Date.now();
    const safeLimit = Math.max(1, Math.trunc(limit));
    const safeWindow = Math.max(1_000, Math.trunc(windowMs));
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
        if (buckets.size >= MAX_TRACKED_KEYS) {
            for (const [k, bucket] of buckets) {
                if (bucket.resetAt <= now) buckets.delete(k);
            }
            if (buckets.size >= MAX_TRACKED_KEYS) {
                const oldest = buckets.keys().next().value;
                if (oldest !== undefined) buckets.delete(oldest);
            }
        }

        const resetAt = now + safeWindow;
        buckets.set(key, { count: 1, resetAt });
        return {
            allowed: true,
            limit: safeLimit,
            remaining: safeLimit - 1,
            resetAt,
            retryAfterSeconds: 0,
        };
    }

    if (existing.count >= safeLimit) {
        return {
            allowed: false,
            limit: safeLimit,
            remaining: 0,
            resetAt: existing.resetAt,
            retryAfterSeconds: Math.max(
                1,
                Math.ceil((existing.resetAt - now) / 1000)
            ),
        };
    }

    existing.count += 1;
    return {
        allowed: true,
        limit: safeLimit,
        remaining: safeLimit - existing.count,
        resetAt: existing.resetAt,
        retryAfterSeconds: 0,
    };
}

/**
 * Distributed fixed-window rate limiter backed by Upstash Redis REST API
 * when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set.
 * Falls back cleanly to the in-memory `rateLimit()` helper when unconfigured
 * or if Redis is transiently unreachable.
 */
export async function checkRateLimit(
    key: string,
    limit: number,
    windowMs: number
): Promise<RateLimitResult> {
    const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
    const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

    if (!restUrl || !restToken || !/^https?:\/\//i.test(restUrl)) {
        return rateLimit(key, limit, windowMs);
    }

    const safeLimit = Math.max(1, Math.trunc(limit));
    const safeWindow = Math.max(1_000, Math.trunc(windowMs));
    const redisKey = `billmint:rl:${key}`;

    try {
        const res = await fetch(`${restUrl}/pipeline`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${restToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify([
                ["INCR", redisKey],
                ["PEXPIRE", redisKey, safeWindow, "NX"],
                ["PTTL", redisKey],
            ]),
            signal: AbortSignal.timeout(1500),
            cache: "no-store",
        });

        if (!res.ok) {
            throw new Error(`Upstash HTTP ${res.status}`);
        }

        const results = (await res.json()) as Array<{
            result?: number;
            error?: string;
        }>;
        if (
            !Array.isArray(results) ||
            results.length < 3 ||
            results.some((r) => r.error)
        ) {
            throw new Error("Malformed Upstash pipeline response");
        }

        const count = Number(results[0].result ?? 0);
        let pttl = Number(results[2].result ?? safeWindow);

        // Guard against a pre-existing key without expiry.
        if (pttl < 0) {
            pttl = safeWindow;
            void fetch(`${restUrl}/pexpire/${encodeURIComponent(redisKey)}/${safeWindow}`, {
                method: "POST",
                headers: { Authorization: `Bearer ${restToken}` },
                signal: AbortSignal.timeout(1000),
                cache: "no-store",
            }).catch(() => undefined);
        }

        const resetAt = Date.now() + pttl;

        if (count > safeLimit) {
            return {
                allowed: false,
                limit: safeLimit,
                remaining: 0,
                resetAt,
                retryAfterSeconds: Math.max(1, Math.ceil(pttl / 1000)),
            };
        }

        return {
            allowed: true,
            limit: safeLimit,
            remaining: Math.max(0, safeLimit - count),
            resetAt,
            retryAfterSeconds: 0,
        };
    } catch (error) {
        console.warn("[billmint:rate-limit] Upstash fallback to memory:", error);
        return rateLimit(key, safeLimit, safeWindow);
    }
}

/**
 * Checks multiple rate-limit buckets concurrently (e.g. IP + authenticated userId).
 * If any bucket blocks, returns the strictest blocking result (longest retryAfterSeconds).
 * Otherwise returns the bucket with the fewest remaining requests.
 */
export async function checkCompositeRateLimit(
    checks: CompositeRateLimitCheck[]
): Promise<RateLimitResult> {
    if (checks.length === 0) {
        return {
            allowed: true,
            limit: 1,
            remaining: 1,
            resetAt: Date.now() + 60_000,
            retryAfterSeconds: 0,
        };
    }

    const results = await Promise.all(
        checks.map((c) => checkRateLimit(c.key, c.limit, c.windowMs))
    );

    const blocked = results.filter((r) => !r.allowed);
    if (blocked.length > 0) {
        return blocked.reduce((worst, cur) =>
            cur.retryAfterSeconds > worst.retryAfterSeconds ? cur : worst
        );
    }

    return results.reduce((tightest, cur) =>
        cur.remaining < tightest.remaining ? cur : tightest
    );
}

/**
 * Builds standard HTTP rate-limit headers for both allowed and 429 responses.
 */
export function buildRateLimitHeaders(
    result: RateLimitResult
): Record<string, string> {
    const headers: Record<string, string> = {
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(Math.max(0, result.remaining)),
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
    };
    if (!result.allowed) {
        headers["Retry-After"] = String(Math.max(1, result.retryAfterSeconds));
    }
    return headers;
}

/**
 * Returns a standardized 429 JSON NextResponse with Retry-After and X-RateLimit-* headers.
 */
export function rateLimitResponse(
    result: RateLimitResult,
    message = "Too many requests. Please wait a moment and try again."
): NextResponse {
    return NextResponse.json(
        {
            ok: false,
            error: message,
            retryAfterSeconds: Math.max(1, result.retryAfterSeconds),
        },
        {
            status: 429,
            headers: {
                "Cache-Control": "no-store",
                ...buildRateLimitHeaders(result),
            },
        }
    );
}

function sanitizeClientToken(raw: string): string {
    return raw
        .trim()
        .slice(0, 64)
        .replace(/[^A-Za-z0-9.:_-]/g, "");
}

/**
 * Best-effort client identity.
 * Prefers edge-proxy headers that are harder for clients to spoof on Vercel/Cloudflare.
 */
export function getClientKey(req: NextRequest): string {
    // Only trust forwarding headers when running behind a declared reverse proxy / platform.
    const candidates: Array<string | null> = [];
    const trustProxy = process.env.TRUST_PROXY_HEADERS?.trim().toLowerCase();
    const isVercel = Boolean(process.env.VERCEL) || trustProxy === "vercel";
    const isCloudflare = trustProxy === "cloudflare";
    const isRender = trustProxy === "render";
    const isDockerProxy = trustProxy === "caddy" || trustProxy === "nginx";

    if (isVercel) {
        candidates.push(req.headers.get("x-vercel-forwarded-for"));
        candidates.push(req.headers.get("x-real-ip"));
        const xff = req.headers.get("x-forwarded-for");
        if (xff) {
            const parts = xff
                .split(",")
                .map((part) => part.trim())
                .filter(Boolean);
            candidates.push(parts[0] ?? null);
        }
    } else if (isCloudflare) {
        candidates.push(req.headers.get("cf-connecting-ip"));
        candidates.push(req.headers.get("x-real-ip"));
    } else if (isRender) {
        // Render appends the verified client hop to X-Forwarded-For; avoid spoofable True-Client-IP.
        const xff = req.headers.get("x-forwarded-for");
        if (xff) {
            const parts = xff
                .split(",")
                .map((part) => part.trim())
                .filter(Boolean);
            candidates.push(parts[parts.length - 1] ?? null);
        }
    } else if (isDockerProxy) {
        // Behind Caddy/Nginx Docker reverse proxy, prefer X-Real-IP set by the proxy,
        // falling back to the rightmost X-Forwarded-For hop appended by the trusted proxy.
        candidates.push(req.headers.get("x-real-ip"));
        const xff = req.headers.get("x-forwarded-for");
        if (xff) {
            const parts = xff
                .split(",")
                .map((part) => part.trim())
                .filter(Boolean);
            candidates.push(parts[parts.length - 1] ?? null);
        }
    }

    for (const candidate of candidates) {
        if (!candidate) continue;
        const first = sanitizeClientToken(candidate.split(",")[0] ?? "");
        if (first) return first;
    }
    return "unknown";
}
