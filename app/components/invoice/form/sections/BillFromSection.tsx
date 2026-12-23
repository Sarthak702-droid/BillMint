"use client";

// RHF
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";

// ShadCn
import {
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import { toast } from "@/components/ui/use-toast";

// Components
import {
    BaseButton,
    FormCustomInput,
    FormInput,
    PartyPicker,
    Subheading,
} from "@/app/components";

// Contexts
import { useTranslationContext } from "@/contexts/TranslationContext";

// Helpers
import { saveBusinessProfile } from "@/lib/businessProfile";
import {
    INDIAN_STATES,
    getStateLabel,
    stateFromGstin,
} from "@/lib/indianStates";

// Styles
import {
    fieldControl,
    fieldLabel,
    fieldRow,
} from "@/app/components/reusables/form-fields/fieldStyles";

// Icons
import { BookmarkCheck, Plus } from "lucide-react";

const BillFromSection = () => {
    const { control, getValues, setValue } = useFormContext();

    const { _t } = useTranslationContext();

    const documentType = useWatch({
        name: "details.documentType",
        control,
    });
    const senderGstin = useWatch({
        name: "sender.gstin",
        control,
    });
    const detectedStateCode = stateFromGstin(senderGstin);
    const detectedStateLabel = detectedStateCode
        ? getStateLabel(detectedStateCode)
        : null;
    const isBillOfSupply = documentType === "bill_of_supply";

    const handleSaveDefault = async () => {
        const sender = getValues("sender");
        const docType = getValues("details.documentType") || "tax_invoice";
        const ok = await saveBusinessProfile({
            sender,
            defaultDocumentType: docType,
        });
        toast({
            title: ok ? "Saved as default" : "Could not save default",
            description: ok
                ? "Your business details will pre-fill new invoices."
                : "Please check browser storage permissions.",
        });
    };

    const CUSTOM_INPUT_NAME = "sender.customInputs";
    const { fields, append, remove } = useFieldArray({
        control: control,
        name: CUSTOM_INPUT_NAME,
    });

    const addNewCustomInput = () => {
        append({
            key: "",
            value: "",
        });
    };

    const removeCustomInput = (index: number) => {
        remove(index);
    };

    return (
        <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Subheading>{_t("form.steps.fromAndTo.billFrom")}:</Subheading>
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

            {/*
             * Your own details are the ones retyped on every invoice, not just
             * on repeat ones, so this side wants the address book at least as
             * much as the other. It also squares the two columns up: with a
             * picker on one side only, Bill To's first field sat ~84px below
             * Bill From's.
             */}
            <PartyPicker kind="sender" />

            <FormInput
                name="sender.name"
                label={_t("form.steps.fromAndTo.name")}
                placeholder="Your name"
            />
            {!isBillOfSupply && (
                <>
                    <div className="flex flex-col gap-1">
                        <FormInput
                            name="sender.gstin"
                            label="GSTIN"
                            placeholder="21AABCU9603R1ZM"
                            maxLength={15}
                            className="uppercase tracking-wide"
                            onChange={(e) => {
                                const next = e.target.value
                                    .toUpperCase()
                                    .replace(/[^A-Z0-9]/g, "")
                                    .slice(0, 15);
                                setValue("sender.gstin", next, {
                                    shouldDirty: true,
                                    shouldValidate: true,
                                });
                                const detectedState = stateFromGstin(next);
                                if (detectedState) {
                                    setValue(
                                        "sender.stateCode",
                                        detectedState,
                                        {
                                            shouldDirty: true,
                                        }
                                    );
                                }
                            }}
                        />
                        {detectedStateLabel && (
                            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                Detected: {detectedStateLabel}
                            </p>
                        )}
                    </div>
                    <FormField
                        control={control}
                        name="sender.stateCode"
                        render={({ field }) => (
                            <FormItem>
                                <div className={fieldRow}>
                                    <FormLabel className={fieldLabel}>
                                        State:
                                    </FormLabel>
                                    <div className={fieldControl}>
                                        <FormControl>
                                            <select
                                                {...field}
                                                value={field.value ?? ""}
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
                                                {INDIAN_STATES.map((state) => (
                                                    <option
                                                        key={state.code}
                                                        value={state.code}
                                                    >
                                                        {state.code} -{" "}
                                                        {state.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </FormControl>
                                        <FormMessage />
                                    </div>
                                </div>
                            </FormItem>
                        )}
                    />
                </>
            )}
            <FormInput
                name="sender.address"
                label={_t("form.steps.fromAndTo.address")}
                placeholder="Your address"
            />
            <FormInput
                name="sender.zipCode"
                label={_t("form.steps.fromAndTo.zipCode")}
                placeholder="Your zip code"
            />
            <FormInput
                name="sender.city"
                label={_t("form.steps.fromAndTo.city")}
                placeholder="Your city"
            />
            <FormInput
                name="sender.country"
                label={_t("form.steps.fromAndTo.country")}
                placeholder="Your country"
            />
            <FormInput
                name="sender.email"
                label={_t("form.steps.fromAndTo.email")}
                placeholder="Your email"
            />
            <FormInput
                name="sender.phone"
                label={_t("form.steps.fromAndTo.phone")}
                placeholder="Your phone number"
                type="text"
                inputMode="tel"
                pattern="[0-9+\-\(\)\s]*"
                aria-describedby="phone-format"
                onInput={(e) => {
                    const target = e.target as HTMLInputElement;
                    target.value = target.value.replace(/[^\d\+\-\(\)\s]/g, "");
                }}
            />
            {/* //? key = field.id fixes a bug where wrong field gets deleted  */}
            {fields?.map((field, index) => (
                <FormCustomInput
                    key={field.id}
                    index={index}
                    location={CUSTOM_INPUT_NAME}
                    removeField={removeCustomInput}
                />
            ))}
            <BaseButton
                tooltipLabel="Add custom input to sender"
                size="sm"
                variant="link"
                className="w-fit"
                onClick={addNewCustomInput}
            >
                <Plus />
                {_t("form.steps.fromAndTo.addCustomInput")}
            </BaseButton>
        </section>
    );
};

export default BillFromSection;
