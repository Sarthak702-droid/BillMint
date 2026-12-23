"use client";

// RHF
import { useFormContext, useWatch } from "react-hook-form";

// ShadCn
import { Switch } from "@/components/ui/switch";

// Components
import { BaseButton, ChargeInput } from "@/app/components";

// Contexts
import { useChargesContext } from "@/contexts/ChargesContext";
import { useTranslationContext } from "@/contexts/TranslationContext";

// Helpers
import { formatINR, formatNumberWithCommas } from "@/lib/helpers";

// Icons
import { Plus, X } from "lucide-react";

// Types
import { InvoiceType } from "@/types";

const GST_RATE_CHIPS = [0, 5, 12, 18, 28] as const;

const Charges = () => {
    const {
        control,
        setValue,
        formState: { errors },
    } = useFormContext<InvoiceType>();

    const { _t } = useTranslationContext();

    const {
        discountSwitch,
        setDiscountSwitch,
        taxSwitch,
        setTaxSwitch,
        shippingSwitch,
        setShippingSwitch,
        discountType,
        setDiscountType,
        taxType,
        setTaxType,
        shippingType,
        setShippingType,
        totalInWordsSwitch,
        setTotalInWordsSwitch,
        currency,
        subTotal,
        totalAmount,
        documentType,
        taxBreakdown,
    } = useChargesContext();

    const isBillOfSupply = documentType === "bill_of_supply";

    const currentTaxMode =
        useWatch({
            name: "details.taxMode",
            control,
        }) ||
        taxBreakdown?.taxMode ||
        "intra";

    const formatMoney = (value: number) =>
        currency === "INR"
            ? formatINR(value)
            : `${formatNumberWithCommas(value)} ${currency}`;

    const switchAmountType = (type: string, setType: (type: string) => void) => {
        if (type == "amount") {
            setType("percentage");
        } else {
            setType("amount");
        }
    };

    const setTaxMode = (nextMode: "intra" | "inter") => {
        setValue("details.taxMode", nextMode, {
            shouldDirty: true,
            shouldTouch: true,
        });
    };

    const currentTaxRate = useWatch({
        name: "details.taxDetails.amount",
        control,
    });

    const applyGstRate = (rate: number) => {
        setTaxSwitch(true);
        setTaxType("percentage");
        setValue("details.taxDetails.amountType", "percentage", {
            shouldDirty: true,
        });
        setValue("details.taxDetails.amount", rate, {
            shouldDirty: true,
            shouldTouch: true,
            shouldValidate: true,
        });
    };

    /*
     * Progressive disclosure.
     *
     * Discount, tax and shipping used to be three always-visible switches
     * sitting above the totals, so every invoice paid the visual cost of three
     * options most invoices never use. They are now "+ Add …" actions that
     * reveal the input, and each revealed row can be removed again.
     */
    const optional = [
        {
            key: "discount",
            label: _t("form.steps.summary.discount"),
            on: discountSwitch,
            setOn: setDiscountSwitch,
            name: "details.discountDetails.amount",
            type: discountType,
            setType: setDiscountType,
        },
        ...(!isBillOfSupply
            ? [
                  {
                      key: "tax",
                      label: _t("form.steps.summary.tax"),
                      on: taxSwitch,
                      setOn: setTaxSwitch,
                      name: "details.taxDetails.amount",
                      type: taxType,
                      setType: setTaxType,
                  } as const,
              ]
            : []),
        {
            key: "shipping",
            label: _t("form.steps.summary.shipping"),
            on: shippingSwitch,
            setOn: setShippingSwitch,
            name: "details.shippingDetails.cost",
            type: shippingType,
            setType: setShippingType,
        },
    ] as const;

    const hidden = optional.filter((o) => !o.on);

    const hasTaxBreakdown =
        !isBillOfSupply &&
        taxBreakdown &&
        (taxBreakdown.cgstAmount > 0 ||
            taxBreakdown.sgstAmount > 0 ||
            taxBreakdown.igstAmount > 0);

    return (
        <div className="flex w-full min-w-0 flex-col gap-3">
            <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">
                    {_t("form.steps.summary.subTotal")}
                </span>
                <span className="tabular-nums">{formatMoney(subTotal)}</span>
            </div>

            {!isBillOfSupply && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
                    <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-muted-foreground">
                            Tax Mode
                        </span>
                        <div
                            role="group"
                            aria-label="Tax Mode"
                            className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5"
                        >
                            <button
                                type="button"
                                aria-pressed={currentTaxMode === "intra"}
                                onClick={() => setTaxMode("intra")}
                                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${
                                    currentTaxMode === "intra"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {currentTaxMode === "intra" && (
                                    <span
                                        className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                                        aria-hidden="true"
                                    />
                                )}
                                Intra-state: CGST + SGST
                            </button>
                            <button
                                type="button"
                                aria-pressed={currentTaxMode === "inter"}
                                onClick={() => setTaxMode("inter")}
                                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${
                                    currentTaxMode === "inter"
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {currentTaxMode === "inter" && (
                                    <span
                                        className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                                        aria-hidden="true"
                                    />
                                )}
                                Inter-state: IGST
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-[11px] font-medium text-muted-foreground">
                            Quick GST:
                        </span>
                        {GST_RATE_CHIPS.map((rate) => {
                            const isActive =
                                taxSwitch &&
                                taxType === "percentage" &&
                                Number(currentTaxRate) === rate;
                            return (
                                <button
                                    key={rate}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() => applyGstRate(rate)}
                                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors ${
                                        isActive
                                            ? "border-emerald-600/40 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300"
                                            : "border-border bg-card text-muted-foreground hover:border-slate-400 hover:text-foreground dark:hover:border-slate-600"
                                    }`}
                                >
                                    {rate}%
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {optional
                .filter((o) => o.on)
                .map((o) => (
                    <div key={o.key} className="flex items-center gap-1">
                        <div className="min-w-0 flex-1">
                            <ChargeInput
                                label={o.label}
                                name={o.name}
                                switchAmountType={switchAmountType}
                                type={o.type}
                                setType={o.setType}
                                currency={currency}
                            />
                        </div>
                        <BaseButton
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                            aria-label={`${_t("form.steps.summary.remove")} ${o.label}`}
                            onClick={() => o.setOn(false)}
                        >
                            <X className="h-3.5 w-3.5" />
                        </BaseButton>
                    </div>
                ))}

            {hasTaxBreakdown && (
                <div className="flex flex-col gap-1 rounded-lg border border-emerald-200/70 bg-emerald-50/50 px-3 py-2 text-xs text-slate-700 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-slate-300">
                    {taxBreakdown.taxMode === "intra" ? (
                        <>
                            <div className="flex items-center justify-between">
                                <span>
                                    CGST{" "}
                                    {taxBreakdown.cgstRate > 0
                                        ? `@ ${taxBreakdown.cgstRate}%`
                                        : ""}
                                </span>
                                <span className="font-medium tabular-nums">
                                    {formatMoney(taxBreakdown.cgstAmount)}
                                </span>
                            </div>
                            <div className="flex items-center justify-between">
                                <span>
                                    SGST{" "}
                                    {taxBreakdown.sgstRate > 0
                                        ? `@ ${taxBreakdown.sgstRate}%`
                                        : ""}
                                </span>
                                <span className="font-medium tabular-nums">
                                    {formatMoney(taxBreakdown.sgstAmount)}
                                </span>
                            </div>
                        </>
                    ) : (
                        <div className="flex items-center justify-between">
                            <span>
                                IGST{" "}
                                {taxBreakdown.igstRate > 0
                                    ? `@ ${taxBreakdown.igstRate}%`
                                    : ""}
                            </span>
                            <span className="font-medium tabular-nums">
                                {formatMoney(taxBreakdown.igstAmount)}
                            </span>
                        </div>
                    )}
                </div>
            )}

            {hidden.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-2 py-1">
                    {hidden.map((o) => (
                        <button
                            key={o.key}
                            type="button"
                            onClick={() => o.setOn(true)}
                            className="inline-flex items-center gap-1 text-sm font-medium text-primary transition-opacity hover:opacity-80"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            {o.label}
                        </button>
                    ))}
                </div>
            )}

            <div className="flex items-baseline justify-between border-t border-border pt-3">
                <span className="font-medium">
                    {_t("form.steps.summary.totalAmount")}
                </span>
                <div className="text-end">
                    <p className="text-lg font-semibold tabular-nums">
                        {formatMoney(totalAmount)}
                    </p>
                    {errors.details?.totalAmount?.message && (
                        <small className="text-sm font-medium text-destructive">
                            {errors.details.totalAmount.message}
                        </small>
                    )}
                </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-sm text-muted-foreground">
                    {_t("form.steps.summary.includeTotalInWords")}
                </span>
                <Switch
                    checked={totalInWordsSwitch}
                    onCheckedChange={setTotalInWordsSwitch}
                    aria-label={_t("form.steps.summary.includeTotalInWords")}
                />
            </div>
        </div>
    );
};

export default Charges;
