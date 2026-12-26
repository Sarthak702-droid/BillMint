import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v3";

import { PRIVACY_NOTICE_VERSION } from "@/lib/legal";
import { recordConsentLog } from "@/lib/server/consentStore";
import { maskEmail } from "@/lib/server/fieldEncryption";
import { checkRateLimit, getClientKey, rateLimitResponse } from "@/lib/server/rateLimit";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { parseJsonBody } from "@/lib/server/validateRequest";

const MAX_WAITLIST_BODY_BYTES = 16 * 1024; // 16KB
const WAITLIST_RATE_LIMIT = 5;
const WAITLIST_RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

const WaitlistPayloadSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(160),
  plan: z.string().trim().max(64).optional(),
  feature: z.string().trim().max(120).optional(),
  consentAccepted: z.literal(true, {
    errorMap: () => ({
      message: "Please accept the Privacy Notice consent checkbox to join the waitlist.",
    }),
  }),
  noticeVersion: z.string().trim().min(1).max(40).optional(),
});

export async function POST(req: NextRequest) {
  const limited = await checkRateLimit(
    `waitlist:${getClientKey(req)}`,
    WAITLIST_RATE_LIMIT,
    WAITLIST_RATE_WINDOW_MS
  );
  if (!limited.allowed) {
    return rateLimitResponse(limited, "Too many submissions. Please try again later.");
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
  const noticeVersion = parsed.data.noticeVersion ?? PRIVACY_NOTICE_VERSION;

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

    // Record verifiable DPDP Rule 3 consent proof (hashed email only, no raw PII).
    void recordConsentLog({
      email,
      purpose: "waitlist_marketing",
      action: "granted",
      accepted: true,
      noticeVersion,
      source: "waitlist_modal",
      req,
      metadata: {
        plan: plan ?? null,
        feature: feature ?? null,
      },
    });

    return NextResponse.json(
      { ok: true, persisted: true, noticeVersion },
      { status: 200 }
    );
  }

  console.info("[billmint:waitlist]", {
    email: maskEmail(email),
    plan,
    feature,
    noticeVersion,
    consentAccepted: true,
    ts: new Date().toISOString(),
  });

  return NextResponse.json(
    { ok: true, persisted: false, noticeVersion },
    { status: 200 }
  );
}
