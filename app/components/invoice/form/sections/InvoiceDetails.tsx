"use client";

// RHF
import { useFormContext, useWatch } from "react-hook-form";

// ShadCn
import {
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";

// Components
import {
    CurrencySelector,
    DatePickerFormField,
    FormInput,
    FormFile,
    Subheading,
    TemplateGallery,
} from "@/app/components";

// Contexts
import { useTranslationContext } from "@/contexts/TranslationContext";

// Helpers
import { INDIAN_STATES } from "@/lib/indianStates";

// Styles
import {
    fieldControl,
    fieldLabel,
    fieldRow,
} from "@/app/components/reusables/form-fields/fieldStyles";

// Hooks
import { useIsDesktop } from "@/hooks/useMediaQuery";

const DUE_DATE_CHIPS = [
    { label: "Today", days: 0 },
    { label: "Net 7", days: 7 },
    { label: "Net 15", days: 15 },
    { label: "Net 30", days: 30 },
] as const;

const InvoiceDetails = () => {
    const { _t } = useTranslationContext();
    const { control, getValues, setValue } = useFormContext();

    const documentType = useWatch({
        name: "details.documentType",
        control,
    });
    const isBillOfSupply = documentType === "bill_of_supply";

    const applyDueOffset = (days: number) => {
        const rawInvoiceDate = getValues("details.invoiceDate");
        const parsed = rawInvoiceDate ? new Date(rawInvoiceDate) : null;
        const base =
            parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
        const nextDue = new Date(base);
        nextDue.setDate(base.getDate() + days);
        setValue("details.dueDate", nextDue, {
            shouldDirty: true,
            shouldTouch: true,
            shouldValidate: true,
        });
    };

    /*
     * Above xl the template, accent and density controls live in the preview
     * toolbar beside the invoice, which is where option B puts them and where
     * they belong — they change the document, not the data. Below xl there is
     * no toolbar, so they stay here.
     *
     * Gated on the hook rather than a CSS `xl:hidden` so only one of the two
     * mounts: two TemplateGallery instances would mean two dialogs.
     */
    const isDesktop = useIsDesktop();

    return (
        <section className="flex flex-col flex-wrap gap-5">
            <Subheading>{_t("form.steps.invoiceDetails.heading")}:</Subheading>

            <div className="grid grid-cols-1 gap-8">
                <div className="flex min-w-0 flex-col gap-3">
                    <FormFile
                        name="details.invoiceLogo"
                        label={_t(
                            "form.steps.invoiceDetails.invoiceLogo.label"
                        )}
                        placeholder={_t(
                            "form.steps.invoiceDetails.invoiceLogo.placeholder"
                        )}
                    />

                    <FormInput
                        name="details.invoiceNumber"
                        label={_t("form.steps.invoiceDetails.invoiceNumber")}
                        placeholder="BM/26-27/001"
                    />

                    <DatePickerFormField
                        name="details.invoiceDate"
                        label={_t("form.steps.invoiceDetails.issuedDate")}
                    />

                    <DatePickerFormField
                        name="details.dueDate"
                        label={_t("form.steps.invoiceDetails.dueDate")}
                    />
                    <div className="flex flex-wrap items-center gap-1.5 shell:@[20rem]:ps-[7.75rem] @xl:ps-[calc(42.5%+1rem)]">
                        {DUE_DATE_CHIPS.map((chip) => (
                            <button
                                key={chip.label}
                                type="button"
                                onClick={() => applyDueOffset(chip.days)}
                                className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-slate-400 hover:bg-card hover:text-foreground dark:hover:border-slate-600"
                            >
                                {chip.label}
                            </button>
                        ))}
                    </div>

                    <CurrencySelector
                        name="details.currency"
                        label={_t("form.steps.invoiceDetails.currency")}
                        placeholder="Select Currency"
                    />

                    {!isBillOfSupply && (
                        <>
                            <FormField
                                control={control}
                                name="details.placeOfSupply"
                                render={({ field }) => (
                                    <FormItem>
                                        <div className={fieldRow}>
                                            <FormLabel className={fieldLabel}>
                                                Place of Supply:
                                            </FormLabel>
                                            <div className={fieldControl}>
                                                <FormControl>
                                                    <select
                                                        {...field}
                                                        value={
                                                            field.value ?? ""
                                                        }
                                                        onChange={(e) =>
                                                            field.onChange(
                                                                e.target.value
                                                            )
                                                        }
                                                        className="h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background transition-colors hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:hover:border-slate-600"
                                                    >
                                                        <option value="">
                                                            Select state
                                                        </option>
                                                        {INDIAN_STATES.map(
                                                            (state) => (
                                                                <option
                                                                    key={
                                                                        state.code
                                                                    }
                                                                    value={
                                                                        state.code
                                                                    }
                                                                >
                                                                    {state.code}{" "}
                                                                    -{" "}
                                                                    {state.name}
                                                                </option>
                                                            )
                                                        )}
                                                    </select>
                                                </FormControl>
                                                <FormMessage />
                                            </div>
                                        </div>
                                    </FormItem>
                                )}
                            />

                            <FormField
                                control={control}
                                name="details.reverseCharge"
                                render={({ field }) => (
                                    <FormItem>
                                        <div className={fieldRow}>
                                            <FormLabel className={fieldLabel}>
                                                Reverse Charge:
                                            </FormLabel>
                                            <div className="flex items-center gap-2.5">
                                                <FormControl>
                                                    <Switch
                                                        checked={Boolean(
                                                            field.value
                                                        )}
                                                        onCheckedChange={
                                                            field.onChange
                                                        }
                                                        aria-label="Reverse Charge"
                                                    />
                                                </FormControl>
                                                <span className="text-xs font-medium text-muted-foreground">
                                                    {field.value ? "Yes" : "No"}
                                                </span>
                                            </div>
                                        </div>
                                    </FormItem>
                                )}
                            />
                        </>
                    )}
                </div>

                {!isDesktop && (
                    <div className="flex min-w-0 flex-col gap-2">
                        <TemplateGallery />
                    </div>
                )}
            </div>
        </section>
    );
};

export default InvoiceDetails;
