import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { checkRateLimit, getClientKey } from "@/lib/server/rateLimit";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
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
  const limited = await checkRateLimit(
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

  const email = parsed.data.email.toLowerCase();
  const plan = parsed.data.plan ?? null;
  const feature = parsed.data.feature ?? null;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase
      .from("waitlist_signups")
      .upsert(
        {
          email,
          plan,
          feature,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "email" }
      );

    if (error) {
      console.error("[billmint:waitlist] Supabase upsert failed:", error.message);
      return NextResponse.json(
        { ok: false, error: "Could not save your signup right now. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, persisted: true }, { status: 200 });
  }

  console.info("[billmint:waitlist]", {
    email: redactEmail(email),
    plan,
    feature,
    ts: new Date().toISOString(),
  });

  return NextResponse.json({ ok: true, persisted: false }, { status: 200 });
}
