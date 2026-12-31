"use client";

import { useMemo } from "react";

// RHF
import { useFormContext, useWatch } from "react-hook-form";

// Components
import {
    AutosaveIndicator,
    WizardStep,
    BillFromSection,
    BillToSection,
    InvoiceDetails,
    Items,
    PaymentInformation,
    InvoiceSummary,
} from "@/app/components";

// Contexts
import { useChargesContext } from "@/contexts/ChargesContext";
import { useTranslationContext } from "@/contexts/TranslationContext";

// Helpers
import { formatINR, formatNumberWithCommas } from "@/lib/helpers";
import { isValidUpiId } from "@/lib/indianStates";

const InvoiceForm = () => {
    const { _t } = useTranslationContext();
    const { totalAmount, currency, taxBreakdown } = useChargesContext();

    const { control, setValue } = useFormContext();

    // Get invoice number variable
    const invoiceNumber = useWatch({
        name: "details.invoiceNumber",
        control,
    });

    const documentType =
        useWatch({
            name: "details.documentType",
            control,
        }) || "tax_invoice";

    const upiId = useWatch({
        name: "details.paymentInformation.upiId",
        control,
    });

    const isBillOfSupply = documentType === "bill_of_supply";
    const hasValidUpi = isValidUpiId(upiId);
    const isQrActive = hasValidUpi && currency === "INR" && totalAmount > 0;

    const formattedGrandTotal =
        currency === "INR"
            ? formatINR(totalAmount || 0)
            : `${formatNumberWithCommas(totalAmount || 0)} ${currency}`;

    const taxModeBadge = isBillOfSupply
        ? "Non-GST"
        : taxBreakdown?.taxMode === "inter"
          ? "IGST"
          : "CGST + SGST";

    const invoiceNumberLabel = useMemo(() => {
        if (invoiceNumber) {
            return `#${invoiceNumber}`;
        } else {
            return _t("form.newInvBadge");
        }
    }, [invoiceNumber, _t]);

    const setDocumentType = (next: "tax_invoice" | "bill_of_supply") => {
        setValue("details.documentType", next, {
            shouldDirty: true,
            shouldTouch: true,
        });
    };

    /*
     * No Card here any more.
     *
     * Every field used to sit inside a card, inside a card, inside a bordered
     * step — three nested borders before you reached an input, which is most of
     * why the form read as busy. The form is now a plain column separated by
     * hairlines, and the only boxed surface left on the page is the invoice
     * preview itself.
     */
    return (
        // `min-h-0` is what actually lets a grid child shrink and scroll; without
        // it the pane grows to its content and the page scrolls instead.
        // `@container` scopes every responsive rule inside the form to the width
        // of this column rather than the viewport. Without it, a `sm:` class
        // fires on a 1440px desktop even though the form itself is a ~420px
        // rail, which is how a 12-column line-item grid ends up in 420px.
        <div className="@container min-w-0 shell:flex shell:min-h-0 shell:flex-col shell:border-e shell:border-border shell:bg-card">
            <div className="mx-auto max-w-2xl shell:min-h-0 shell:flex-1 shell:overflow-y-auto shell:p-5 xl:mx-0">
                {/*
                  * A meta row, not a heading.
                  *
                  * This used to be "Invoice" over "Generate Invoice" — a title
                  * and a subtitle labelling a form that is plainly visible,
                  * costing ~64px of a rail whose whole problem is height. What
                  * is left is the two things here a user acts on: whether the
                  * draft is saved, and which invoice this is.
                  *
                  * Still not an <h1>: every invoice template renders headings
                  * inside the live preview, so the document already carries
                  * headings made of the user's own data. The real h1 is in
                  * LandingContent.
                  */}
                <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 shell:mb-3">
                    <AutosaveIndicator />
                    <span className="text-sm font-medium text-muted-foreground tabular-nums">
                        {invoiceNumberLabel}
                    </span>
                </div>

                <div
                    role="group"
                    aria-label="Document type"
                    className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
                >
                    <button
                        type="button"
                        aria-pressed={!isBillOfSupply}
                        onClick={() => setDocumentType("tax_invoice")}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                            !isBillOfSupply
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        {!isBillOfSupply && (
                            <span
                                className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                                aria-hidden="true"
                            />
                        )}
                        Tax Invoice (GST)
                    </button>
                    <button
                        type="button"
                        aria-pressed={isBillOfSupply}
                        onClick={() => setDocumentType("bill_of_supply")}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                            isBillOfSupply
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        {isBillOfSupply && (
                            <span
                                className="h-1.5 w-1.5 rounded-full bg-slate-500"
                                aria-hidden="true"
                            />
                        )}
                        Bill of Supply (Non-GST)
                    </button>
                </div>

                {/*
                 * react-use-wizard is gone; the active step lives in
                 * WizardContext. `step` indexes into WIZARD_STEPS, which is
                 * now the single source of order and labels.
                 */}
                <WizardStep step={0}>
                    {/*
                     * Two columns when the form column is wide enough to hold
                     * them, one when it is not. This used to be `md:` plus an
                     * `xl:` override undoing it, because the viewport said
                     * "wide" while the form column was actually the narrow half
                     * of a split layout. A container query states the real rule
                     * once: split at 672px of column, stack below.
                     */}
                    {/*
                     * `shell:` as well as `@2xl:`, because in the desktop rail
                     * the two sections side by side are *shorter* than the two
                     * stacked: ~560px against ~790px. Each half is only ~190px
                     * though, far too narrow for a 7rem label beside its
                     * input, so each is its own `@container` and the rows
                     * inside fall back to stacked — see fieldStyles.ts.
                     *
                     * Not width-gated below shell: a 430px phone's form column
                     * is the same width as the 1280px rail, and phones must
                     * keep the single stacked column that is signed off.
                     */}
                    <div className="grid grid-cols-1 divide-y divide-border shell:grid-cols-2 shell:gap-5 shell:divide-y-0 @2xl:grid-cols-2 @2xl:gap-8 @2xl:divide-y-0">
                        <div className="@container pb-8 shell:pb-0 @2xl:pb-0">
                            <BillFromSection />
                        </div>

                        <div className="@container pt-8 shell:pt-0 @2xl:pt-0">
                            <BillToSection />
                        </div>
                    </div>
                </WizardStep>

                <WizardStep step={1}>
                    <InvoiceDetails />
                </WizardStep>

                <WizardStep step={2}>
                    <Items />
                </WizardStep>

                <WizardStep step={3}>
                    <PaymentInformation />
                </WizardStep>

                <WizardStep step={4}>
                    <InvoiceSummary />
                </WizardStep>
            </div>

            {/* Sticky Live Summary Strip */}
            <div className="sticky bottom-[68px] z-10 mt-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/95 px-4 py-2.5 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-card/85 xl:bottom-0 shell:mt-0 shell:rounded-none shell:border-x-0 shell:border-b-0 shell:px-5 shell:shadow-none">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2 py-0.5 font-medium text-foreground">
                        {taxModeBadge}
                    </span>
                    {isQrActive && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                            <span
                                className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                                aria-hidden="true"
                            />
                            UPI Ready
                        </span>
                    )}
                </div>
                <div className="flex items-baseline gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Total
                    </span>
                    <span className="text-sm font-semibold tabular-nums text-foreground">
                        {formattedGrandTotal}
                    </span>
                </div>
            </div>
        </div>
    );
};

export default InvoiceForm;
