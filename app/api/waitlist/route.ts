import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const WaitlistPayloadSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(160),
  plan: z.string().trim().max(64).optional(),
  feature: z.string().trim().max(120).optional(),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const parsed = WaitlistPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message || "Invalid waitlist submission",
      },
      { status: 400 }
    );
  }

  console.info("[billmint:waitlist]", {
    email: parsed.data.email,
    plan: parsed.data.plan ?? null,
    feature: parsed.data.feature ?? null,
    ts: new Date().toISOString(),
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}
