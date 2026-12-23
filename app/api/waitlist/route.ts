import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { getClientKey, rateLimit } from "@/lib/server/rateLimit";
import { parseJsonBody } from "@/lib/server/validateRequest";

const MAX_WAITLIST_BODY_BYTES = 16 * 1024; // 16KB
const WAITLIST_RATE_LIMIT = 5;
const WAITLIST_RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

const WaitlistPayloadSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(160),
  plan: z.string().trim().max(64).optional(),
  feature: z.string().trim().max(120).optional(),
});

const redactEmail = (email: string): string => {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const prefix = local.slice(0, 1);
  return `${prefix}***@${domain}`;
};

export async function POST(req: NextRequest) {
  const limited = rateLimit(
    `waitlist:${getClientKey(req)}`,
    WAITLIST_RATE_LIMIT,
    WAITLIST_RATE_WINDOW_MS
  );
  if (!limited.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many submissions. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(limited.retryAfterSeconds) },
      }
    );
  }

  const parsed = await parseJsonBody(
    req,
    WaitlistPayloadSchema,
    MAX_WAITLIST_BODY_BYTES
  );
  if (!parsed.ok) return parsed.response;

  console.info("[billmint:waitlist]", {
    email: redactEmail(parsed.data.email),
    plan: parsed.data.plan ?? null,
    feature: parsed.data.feature ?? null,
    ts: new Date().toISOString(),
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}
