import type { NextRequest } from "next/server";

type Bucket = { count: number; resetAt: number };

/**
 * In-memory fixed-window rate limiter.
 *
 * Deliberately simple: this is a single-process guard to stop endpoints from
 * being trivially abused, not a distributed quota system. On a multi-instance
 * or serverless deployment each instance keeps its own counter.
 *
 * Production scaling path (Issue #23): configure an Upstash Redis REST adapter
 * (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) and swap the bucket
 * lookup here behind an async `checkRateLimit()` helper when launching paid Pro
 * traffic.
 */
const buckets = new Map<string, Bucket>();

/** Bounds memory use if a lot of distinct keys are seen. */
const MAX_TRACKED_KEYS = 10_000;

export type RateLimitResult = {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
};

export function rateLimit(
    key: string,
    limit: number,
    windowMs: number
): RateLimitResult {
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
        if (buckets.size >= MAX_TRACKED_KEYS) {
            for (const [k, bucket] of buckets) {
                if (bucket.resetAt <= now) buckets.delete(k);
            }
            // Still full of live entries — drop the oldest to stay bounded.
            if (buckets.size >= MAX_TRACKED_KEYS) {
                const oldest = buckets.keys().next().value;
                if (oldest !== undefined) buckets.delete(oldest);
            }
        }

        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
    }

    if (existing.count >= limit) {
        return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds: Math.max(
                1,
                Math.ceil((existing.resetAt - now) / 1000)
            ),
        };
    }

    existing.count += 1;
    return {
        allowed: true,
        remaining: limit - existing.count,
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

    if (!restUrl || !restToken) {
        return rateLimit(key, limit, windowMs);
    }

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
                ["PEXPIRE", redisKey, windowMs, "NX"],
                ["PTTL", redisKey],
            ]),
            signal: AbortSignal.timeout(1500),
            cache: "no-store",
        });

        if (!res.ok) {
            throw new Error(`Upstash HTTP ${res.status}`);
        }

        const results = (await res.json()) as Array<{ result?: number; error?: string }>;
        if (!Array.isArray(results) || results.length < 3 || results.some((r) => r.error)) {
            throw new Error("Malformed Upstash pipeline response");
        }

        const count = Number(results[0].result ?? 0);
        const pttl = Number(results[2].result ?? windowMs);

        if (count > limit) {
            return {
                allowed: false,
                remaining: 0,
                retryAfterSeconds: Math.max(1, Math.ceil((pttl > 0 ? pttl : windowMs) / 1000)),
            };
        }

        return {
            allowed: true,
            remaining: Math.max(0, limit - count),
            retryAfterSeconds: 0,
        };
    } catch (error) {
        console.warn("[billmint:rate-limit] Upstash fallback to memory:", error);
        return rateLimit(key, limit, windowMs);
    }
}

/**
 * Best-effort client identity. Behind a proxy this is the forwarded address;
 * it is spoofable, which is why it gates abuse rather than authorisation.
 */
export function getClientKey(req: NextRequest): string {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) return forwarded.split(",")[0].trim();
    return req.headers.get("x-real-ip") ?? "unknown";
}
