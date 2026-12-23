import { readSecure, removeSecure, writeSecure } from "@/lib/secureStore";
import type { InvoiceType } from "@/types";

const BUSINESS_PROFILE_KEY = "billmint:businessProfile";

export type BusinessProfile = {
  sender?: Partial<InvoiceType["sender"]>;
  paymentInformation?: Partial<
    NonNullable<InvoiceType["details"]["paymentInformation"]>
  >;
  defaultDocumentType?: "tax_invoice" | "bill_of_supply";
};

export async function readBusinessProfile(): Promise<BusinessProfile | null> {
  return readSecure<BusinessProfile>(BUSINESS_PROFILE_KEY);
}

export async function saveBusinessProfile(
  profile: BusinessProfile
): Promise<boolean> {
  const existing = (await readBusinessProfile()) ?? {};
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
  return writeSecure(BUSINESS_PROFILE_KEY, merged);
}

export async function clearBusinessProfile(): Promise<void> {
  await removeSecure(BUSINESS_PROFILE_KEY);
}
