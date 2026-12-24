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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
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

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseLocalDate(value: unknown): Date | null {
    if (!value) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }
    if (typeof value === "string") {
        const match = DATE_ONLY_PATTERN.exec(value.trim());
        if (match) {
            const [, year, month, day] = match;
            const localDate = new Date(
                Number(year),
                Number(month) - 1,
                Number(day)
            );
            return Number.isNaN(localDate.getTime()) ? null : localDate;
        }
    }
    const parsed = new Date(value as string | number);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const InvoiceDetails = () => {
    const { _t } = useTranslationContext();
    const { control, getValues, setValue } = useFormContext();

    const documentType = useWatch({
        name: "details.documentType",
        control,
    });
    const invoiceDate = useWatch({
        name: "details.invoiceDate",
        control,
    });
    const dueDate = useWatch({
        name: "details.dueDate",
        control,
    });
    const isBillOfSupply = documentType === "bill_of_supply";

    const activeDueOffsetDays = (() => {
        const start = parseLocalDate(invoiceDate);
        const end = parseLocalDate(dueDate);
        if (!start || !end) return null;
        const startMidnight = new Date(
            start.getFullYear(),
            start.getMonth(),
            start.getDate()
        ).getTime();
        const endMidnight = new Date(
            end.getFullYear(),
            end.getMonth(),
            end.getDate()
        ).getTime();
        return Math.round((endMidnight - startMidnight) / 86_400_000);
    })();

    const applyDueOffset = (days: number) => {
        const parsed = parseLocalDate(getValues("details.invoiceDate"));
        const base = parsed ?? new Date();
        const nextDue = new Date(
            base.getFullYear(),
            base.getMonth(),
            base.getDate() + days
        );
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
                        {DUE_DATE_CHIPS.map((chip) => {
                            const isActive = activeDueOffsetDays === chip.days;
                            return (
                                <button
                                    key={chip.label}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() => applyDueOffset(chip.days)}
                                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                        isActive
                                            ? "border-emerald-600/40 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300"
                                            : "border-border bg-muted/50 text-muted-foreground hover:border-slate-400 hover:bg-card hover:text-foreground dark:hover:border-slate-600"
                                    }`}
                                >
                                    {chip.label}
                                </button>
                            );
                        })}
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
                                                <Select
                                                    value={
                                                        field.value || undefined
                                                    }
                                                    onValueChange={
                                                        field.onChange
                                                    }
                                                >
                                                    <FormControl>
                                                        <SelectTrigger className="h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background transition-colors hover:border-slate-400 focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:hover:border-slate-600">
                                                            <SelectValue placeholder="Select state" />
                                                        </SelectTrigger>
                                                    </FormControl>
                                                    <SelectContent className="max-h-72">
                                                        {INDIAN_STATES.map(
                                                            (state) => (
                                                                <SelectItem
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
                                                                </SelectItem>
                                                            )
                                                        )}
                                                    </SelectContent>
                                                </Select>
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
