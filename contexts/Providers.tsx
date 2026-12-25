"use client";

import React, { useEffect, useRef } from "react";

// RHF
import { FormProvider, useForm } from "react-hook-form";

// Zod
import { zodResolver } from "@hookform/resolvers/zod";

// Schema
import { InvoiceSchema } from "@/lib/schemas";

// Radix
import { DirectionProvider } from "@radix-ui/react-direction";

// Next Intl
import { useLocale } from "next-intl";
import { usePathname } from "next/navigation";

// Toast
import { toast } from "@/components/ui/use-toast";

// Context
import { ThemeProvider } from "@/contexts/ThemeProvider";
import { TranslationProvider } from "@/contexts/TranslationContext";
import { InvoiceContextProvider } from "@/contexts/InvoiceContext";
import { ChargesContextProvider } from "@/contexts/ChargesContext";

// Storage
import { readSecure } from "@/lib/secureStore";

// Types
import { InvoiceType } from "@/types";

// Variables
import {
  FORM_DEFAULT_VALUES,
  LOCALES,
  LOCAL_STORAGE_INVOICE_DRAFT_KEY,
  dirForLocale,
} from "@/lib/variables";

// UPI deep-link embed
import { formatINR } from "@/lib/helpers";
import {
  hasPopulatedInvoiceItems,
  parseInvoiceAmount,
  parseUpiEmbedParams,
  stripUpiEmbedParams,
} from "@/lib/upiEmbed";

const isInvoiceBuilderPath = (pathname: string | null): boolean => {
  if (!pathname) return false;
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/") return true;
  const segments = normalized.split("/").filter(Boolean);
  return segments.length === 1 && LOCALES.some((l) => l.code === segments[0]);
};

// Helpers
/**
 * Restores the saved draft. Async because the draft is encrypted at rest —
 * see lib/secureStore. It was already read in a mount effect rather than
 * during render, so awaiting it changes when the form repopulates by a
 * microtask, not which paint it lands in.
 */
const readDraft = async (): Promise<InvoiceType | null> => {
  /*
   * Read loosely, then revive. The stored dates are ISO strings and the form
   * wants Date objects, so this deliberately does not read as InvoiceType —
   * the whole point of this step is that the parsed value does not match the
   * type yet.
   */
  const parsed = await readSecure<{
    details?: { invoiceDate?: unknown; dueDate?: unknown };
  }>(LOCAL_STORAGE_INVOICE_DRAFT_KEY);
  if (!parsed) return null;

  // revive dates
  if (parsed.details) {
    if (parsed.details.invoiceDate)
      parsed.details.invoiceDate = new Date(
        parsed.details.invoiceDate as string
      );
    if (parsed.details.dueDate)
      parsed.details.dueDate = new Date(parsed.details.dueDate as string);
  }
  return parsed as unknown as InvoiceType;
};

type ProvidersProps = {
  children: React.ReactNode;
};

const Providers = ({ children }: ProvidersProps) => {
  /*
   * Radix reads direction from its own context, not from the document, so
   * without this its menus, popovers and tabs stay left-to-right on an RTL
   * page while everything around them mirrors.
   */
  const dir = dirForLocale(useLocale());
  const pathname = usePathname();
  const draftReadyRef = useRef<Promise<void>>(Promise.resolve());

  const form = useForm<InvoiceType>({
    // InvoiceSchema uses zod/v3 while @hookform/resolvers/zod types read root zod@4.
    // Runtime behavior is identical (parseAsync + Array.isArray(error.errors)).
    resolver: zodResolver(
      InvoiceSchema as unknown as Parameters<typeof zodResolver>[0]
    ),
    defaultValues: FORM_DEFAULT_VALUES,
    /*
     * Default is "onSubmit", which meant `errors` stayed empty until a failed
     * submit — so the wizard could not distinguish "fine" from "not filled in
     * yet". onTouched surfaces problems as the user leaves a field, without
     * shouting at them mid-typing.
     */
    mode: "onTouched",
  });

  // Hydrate once on mount
  useEffect(() => {
    let active = true;
    const promise = readDraft().then((draft) => {
      if (active && draft) {
        form.reset(draft, { keepDefaultValues: false });
      }
    });
    draftReadyRef.current = promise;
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Consume one-shot UPI embed params when landing on the invoice builder
  // (works for both direct loads and client-side <Link> navigations).
  // Runs strictly after draft hydration so readDraft() never wipes the embed.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isInvoiceBuilderPath(pathname)) return;
    const embed = parseUpiEmbedParams(window.location.search);
    if (!embed) return;

    let active = true;
    void draftReadyRef.current.then(() => {
      if (!active) return;

      const current = form.getValues();
      const prevUpiId = current?.details?.paymentInformation?.upiId?.trim() ?? "";
      const existingCurrency = current?.details?.currency || "INR";
      const existingTotal = parseInvoiceAmount(current?.details?.totalAmount);
      const alreadyPopulated = hasPopulatedInvoiceItems(
        current?.details?.items,
        existingTotal
      );

      form.setValue("details.paymentInformation.upiId", embed.upiId, {
        shouldDirty: true,
        shouldValidate: true,
      });

      if (embed.upiPayeeName !== undefined) {
        form.setValue(
          "details.paymentInformation.upiPayeeName",
          embed.upiPayeeName,
          { shouldDirty: true }
        );
      } else if (prevUpiId && prevUpiId !== embed.upiId) {
        form.setValue("details.paymentInformation.upiPayeeName", "", {
          shouldDirty: true,
        });
      }

      let effectiveCurrency = existingCurrency;
      let effectiveTotal = existingTotal;

      // Seed the first blank row when embedding from the QR tool into an empty
      // invoice so the dynamic QR renders immediately instead of staying hidden
      // behind totalAmount === 0.
      if (!alreadyPopulated && embed.upiAmount && embed.upiAmount > 0) {
        form.setValue("details.currency", "INR", { shouldDirty: true });
        form.setValue(
          "details.items",
          [
            {
              name: embed.upiNote || "Payment",
              description: "",
              hsnSac: "",
              quantity: 1,
              unitPrice: embed.upiAmount,
              total: embed.upiAmount,
            },
          ],
          { shouldDirty: true }
        );
        form.setValue("details.subTotal", embed.upiAmount, {
          shouldDirty: true,
        });
        form.setValue("details.totalAmount", embed.upiAmount, {
          shouldDirty: true,
        });
        effectiveCurrency = "INR";
        effectiveTotal = embed.upiAmount;
      }

      window.history.replaceState(
        window.history.state,
        "",
        stripUpiEmbedParams(window.location.href)
      );

      if (effectiveCurrency !== "INR") {
        toast({
          title: "UPI ID added to invoice",
          description: `${embed.upiId} saved. Switch currency to INR to show the QR code.`,
        });
      } else if (!(effectiveTotal > 0)) {
        toast({
          title: "UPI ID added to invoice",
          description: `${embed.upiId} saved. Add a line item amount (> ₹0) to show the QR code.`,
        });
      } else {
        toast({
          title: "UPI QR added to invoice",
          description: `${embed.upiId} (${formatINR(effectiveTotal)}) is live on your invoice.`,
        });
      }
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <DirectionProvider dir={dir}>
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <TranslationProvider>
        <FormProvider {...form}>
          <InvoiceContextProvider>
            <ChargesContextProvider>{children}</ChargesContextProvider>
          </InvoiceContextProvider>
        </FormProvider>
      </TranslationProvider>
    </ThemeProvider>
    </DirectionProvider>
  );
};

export default Providers;
