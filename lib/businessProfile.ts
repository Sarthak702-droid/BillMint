import { touchCloudSyncEntity } from "@/lib/cloudSyncMeta";
import { readSecure, updateSecure } from "@/lib/secureStore";
import type { InvoiceType } from "@/types";

const BUSINESS_PROFILE_KEY = "billmint:businessProfile";
const SKIPPED_CONCURRENT_ERR = "__BILLMINT_SYNC_SKIPPED_CONCURRENT__";

let businessProfileEpoch = 0;

export function getBusinessProfileMutationEpoch(): number {
  return businessProfileEpoch;
}

export type BusinessProfile = {
  sender?: Partial<InvoiceType["sender"]>;
  paymentInformation?: Partial<
    NonNullable<InvoiceType["details"]["paymentInformation"]>
  >;
  defaultDocumentType?: "tax_invoice" | "bill_of_supply";
};

export async function readBusinessProfile(): Promise<BusinessProfile | null> {
  return readSecure<BusinessProfile | null>(BUSINESS_PROFILE_KEY);
}

export async function saveBusinessProfile(
  profile: BusinessProfile
): Promise<boolean> {
  businessProfileEpoch += 1;
  const outcome = await updateSecure<BusinessProfile | null>(
    BUSINESS_PROFILE_KEY,
    (current) => {
      businessProfileEpoch += 1;
      const existing = current ?? {};
      const merged: BusinessProfile = {
        sender: profile.sender
          ? { ...(existing.sender ?? {}), ...profile.sender }
          : existing.sender,
        paymentInformation: profile.paymentInformation
          ? {
              ...(existing.paymentInformation ?? {}),
              ...profile.paymentInformation,
            }
          : existing.paymentInformation,
        defaultDocumentType:
          profile.defaultDocumentType ?? existing.defaultDocumentType,
      };
      return { ok: true, value: merged };
    }
  );
  if (outcome.ok) {
    await touchCloudSyncEntity("businessProfile").catch(() => {});
  }
  return outcome.ok;
}

export async function overwriteBusinessProfileFromSync(
  profile: BusinessProfile | null,
  expectedEpoch?: number
): Promise<{ ok: boolean; skipped?: boolean }> {
  const outcome = await updateSecure<BusinessProfile | null>(
    BUSINESS_PROFILE_KEY,
    () => {
      if (
        expectedEpoch !== undefined &&
        businessProfileEpoch !== expectedEpoch
      ) {
        return { ok: false, error: SKIPPED_CONCURRENT_ERR };
      }
      return { ok: true, value: profile };
    }
  );
  if (!outcome.ok && outcome.error === SKIPPED_CONCURRENT_ERR) {
    return { ok: true, skipped: true };
  }
  return { ok: outcome.ok };
}

export async function clearBusinessProfile(): Promise<void> {
  businessProfileEpoch += 1;
  const outcome = await updateSecure<BusinessProfile | null>(
    BUSINESS_PROFILE_KEY,
    () => {
      businessProfileEpoch += 1;
      return { ok: true, value: null };
    }
  );
  if (outcome.ok) {
    await touchCloudSyncEntity("businessProfile").catch(() => {});
  }
}
