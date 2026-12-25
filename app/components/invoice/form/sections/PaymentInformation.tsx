"use client";

// RHF
import { useFormContext, useWatch } from "react-hook-form";

// ShadCn
import { toast } from "@/components/ui/use-toast";

// Components
import { BaseButton, FormInput, Subheading } from "@/app/components";

// Contexts
import { useChargesContext } from "@/contexts/ChargesContext";
import { useTranslationContext } from "@/contexts/TranslationContext";

// Helpers
import { saveBusinessProfile } from "@/lib/businessProfile";
import { isValidUpiId } from "@/lib/indianStates";

// Icons
import { AlertCircle, BookmarkCheck, Building2, CheckCircle2, QrCode } from "lucide-react";

const PaymentInformation = () => {
    const { _t } = useTranslationContext();
    const { totalAmount, currency } = useChargesContext();
    const { control, getValues, setValue } = useFormContext();

    const upiId = useWatch({
        name: "details.paymentInformation.upiId",
        control,
    });
    const senderName = useWatch({
        name: "sender.name",
        control,
    });
    const hasValidUpi = isValidUpiId(upiId);
    const qrReady = hasValidUpi && currency === "INR" && totalAmount > 0;

    const handleSaveDefault = async () => {
        const paymentInformation = getValues("details.paymentInformation");
        const sender = getValues("sender");
        const docType = getValues("details.documentType") || "tax_invoice";
        const ok = await saveBusinessProfile({
            sender,
            paymentInformation,
            defaultDocumentType: docType,
        });
        toast({
            title: ok ? "Saved as default" : "Could not save default",
            description: ok
                ? "Your payment details will pre-fill new invoices."
                : "Please check browser storage permissions.",
        });
    };

    return (
        <section className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Subheading>
                    {_t("form.steps.paymentInfo.heading")}:
                </Subheading>
                <BaseButton
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={handleSaveDefault}
                >
                    <BookmarkCheck className="h-3.5 w-3.5" />
                    Save as My Default
                </BaseButton>
            </div>

            {/* UPI Instant Pay */}
            <div className="rounded-xl border border-border bg-muted/30 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                            <QrCode className="h-4 w-4" />
                        </span>
                        <div>
                            <h3 className="text-sm font-semibold text-foreground">
                                UPI Instant Pay
                            </h3>
                            <p className="text-[11px] text-muted-foreground">
                                Auto-generates a scannable QR on your invoice
                            </p>
                        </div>
                    </div>
                    {qrReady ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            UPI QR active on invoice
                        </span>
                    ) : hasValidUpi ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300">
                            <AlertCircle className="h-3.5 w-3.5" />
                            {currency !== "INR"
                                ? "Switch currency to INR for QR"
                                : "Add item amount (> ₹0) to show QR"}
                        </span>
                    ) : null}
                </div>

                <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2">
                    <FormInput
                        name="details.paymentInformation.upiId"
                        label="UPI ID"
                        placeholder="name@okaxis"
                        vertical
                    />
                    <FormInput
                        name="details.paymentInformation.upiPayeeName"
                        label="UPI Payee Name"
                        placeholder={senderName || "Payee name"}
                        vertical
                    />
                </div>
            </div>

            {/* Bank Transfer (Optional) */}
            <div className="border-t border-border pt-5">
                <div className="mb-4 flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-muted-foreground" />
                    <h3 className="text-sm font-semibold text-foreground">
                        Bank Transfer{" "}
                        <span className="font-normal text-muted-foreground">
                            (Optional)
                        </span>
                    </h3>
                </div>

                <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2">
                    <FormInput
                        name="details.paymentInformation.bankName"
                        label={_t("form.steps.paymentInfo.bankName")}
                        placeholder={_t("form.steps.paymentInfo.bankName")}
                        vertical
                    />
                    <FormInput
                        name="details.paymentInformation.ifscCode"
                        label="IFSC Code"
                        placeholder="HDFC0001234"
                        maxLength={11}
                        className="uppercase tracking-wide"
                        onChange={(e) => {
                            const next = e.target.value
                                .toUpperCase()
                                .replace(/[^A-Z0-9]/g, "")
                                .slice(0, 11);
                            setValue(
                                "details.paymentInformation.ifscCode",
                                next,
                                {
                                    shouldDirty: true,
                                    shouldValidate: true,
                                }
                            );
                        }}
                        vertical
                    />
                    <FormInput
                        name="details.paymentInformation.accountName"
                        label={_t("form.steps.paymentInfo.accountName")}
                        placeholder={_t("form.steps.paymentInfo.accountName")}
                        vertical
                    />
                    <FormInput
                        name="details.paymentInformation.accountNumber"
                        label={_t("form.steps.paymentInfo.accountNumber")}
                        placeholder={_t(
                            "form.steps.paymentInfo.accountNumber"
                        )}
                        vertical
                    />
                </div>
            </div>
        </section>
    );
};

export default PaymentInformation;
