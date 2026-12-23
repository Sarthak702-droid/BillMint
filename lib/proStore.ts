import { readSecure, removeSecure, writeSecure } from "@/lib/secureStore";

const PRO_STATE_KEY = "billmint:proState";

export const PRO_KEY_REGEX = /^BM-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export type ProPlanId =
  | "free"
  | "pro_monthly"
  | "pro_yearly"
  | "agency"
  | "founding_lifetime";

export type ProState = {
  plan: ProPlanId;
  licenseKey?: string;
  waitlistEmail?: string;
  waitlistInterests?: string[];
  activatedAt?: number;
};

export function isValidProKeyFormat(key: string): boolean {
  return PRO_KEY_REGEX.test(key.trim().toUpperCase());
}

export async function readProState(): Promise<ProState> {
  const stored = await readSecure<ProState>(PRO_STATE_KEY);
  if (!stored || typeof stored !== "object" || !stored.plan) {
    return { plan: "free" };
  }
  return stored;
}

export async function isProActive(): Promise<boolean> {
  const state = await readProState();
  return (
    state.plan !== "free" &&
    typeof state.licenseKey === "string" &&
    PRO_KEY_REGEX.test(state.licenseKey.trim().toUpperCase())
  );
}

export async function activateLicenseKey(
  key: string
): Promise<{ ok: boolean; error?: string; state?: ProState }> {
  const normalized = key.trim().toUpperCase();
  if (!PRO_KEY_REGEX.test(normalized)) {
    return {
      ok: false,
      error: "Invalid key format. Expected BM-PRO-XXXX-XXXX.",
    };
  }

  const existing = await readProState();
  const nextState: ProState = {
    ...existing,
    plan: "founding_lifetime",
    licenseKey: normalized,
    activatedAt: Date.now(),
  };

  const saved = await writeSecure(PRO_STATE_KEY, nextState);
  if (!saved) {
    return {
      ok: false,
      error: "Unable to save license key in browser storage.",
    };
  }

  return { ok: true, state: nextState };
}

export async function clearProLicense(): Promise<void> {
  const existing = await readProState();
  if (!existing.waitlistEmail && !(existing.waitlistInterests?.length)) {
    await removeSecure(PRO_STATE_KEY);
    return;
  }
  await writeSecure(PRO_STATE_KEY, {
    plan: "free",
    waitlistEmail: existing.waitlistEmail,
    waitlistInterests: existing.waitlistInterests,
  } satisfies ProState);
}

export async function saveWaitlistEntry(
  email: string,
  plan?: ProPlanId,
  feature?: string
): Promise<boolean> {
  const trimmedEmail = email.trim();
  const existing = await readProState();
  const interests = new Set(existing.waitlistInterests ?? []);
  if (plan && plan !== "free") interests.add(plan);
  if (feature && feature.trim()) interests.add(feature.trim());

  const nextState: ProState = {
    ...existing,
    waitlistEmail: trimmedEmail,
    waitlistInterests: Array.from(interests),
  };

  return writeSecure(PRO_STATE_KEY, nextState);
}
