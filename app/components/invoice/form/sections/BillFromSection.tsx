"use client";

// React / Next
import { useState } from "react";
import dynamic from "next/dynamic";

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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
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

// Hooks
import { useEntitlement } from "@/hooks/useEntitlement";

// Helpers
import type { BrandProfile } from "@/lib/brands";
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
import { Building2, Plus } from "lucide-react";

const BrandsModal = dynamic(
    () => import("@/app/components/modals/agency/BrandsModal"),
    { ssr: false }
);

const ProModal = dynamic(
    () => import("@/app/components/modals/pro/ProModal"),
    { ssr: false }
);

const BillFromSection = () => {
    const { control, getValues, setValue } = useFormContext();

    const { _t } = useTranslationContext();
    const { isAgency, authenticated, boundUserId } = useEntitlement();
    const [brandsOpen, setBrandsOpen] = useState(false);
    const [proModalOpen, setProModalOpen] = useState(false);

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

    const handleApplyBrand = (brand: BrandProfile) => {
        const s = brand.sender ?? {};
        setValue("sender.name", s.name ?? "", { shouldDirty: true });
        setValue("sender.address", s.address ?? "", { shouldDirty: true });
        setValue("sender.zipCode", s.zipCode ?? "", { shouldDirty: true });
        setValue("sender.city", s.city ?? "", { shouldDirty: true });
        setValue("sender.country", s.country ?? "", { shouldDirty: true });
        setValue("sender.email", s.email ?? "", { shouldDirty: true });
        setValue("sender.phone", s.phone ?? "", { shouldDirty: true });
        setValue("sender.gstin", s.gstin ?? "", { shouldDirty: true });
        setValue("sender.pan", s.pan ?? "", { shouldDirty: true });
        setValue("sender.stateCode", s.stateCode ?? "", { shouldDirty: true });
        setValue("details.documentType", brand.defaultDocumentType, { shouldDirty: true });
        setValue("details.invoiceLogo", brand.logoDataUrl ?? "", { shouldDirty: true });
        const p = brand.paymentInformation ?? {};
        setValue("details.paymentInformation.bankName", p.bankName ?? "", { shouldDirty: true });
        setValue("details.paymentInformation.accountName", p.accountName ?? "", { shouldDirty: true });
        setValue("details.paymentInformation.accountNumber", p.accountNumber ?? "", { shouldDirty: true });
        setValue("details.paymentInformation.ifscCode", p.ifscCode ?? "", { shouldDirty: true });
        setValue("details.paymentInformation.upiId", p.upiId ?? "", { shouldDirty: true });
        toast({
            title: "Brand applied",
            description: `Invoice switched to ${brand.name}.`,
        });
    };

    return (
        <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Subheading>{_t("form.steps.fromAndTo.billFrom")}:</Subheading>
                <BaseButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                        if (isAgency && authenticated) {
                            setBrandsOpen(true);
                        } else {
                            setProModalOpen(true);
                        }
                    }}
                >
                    <Building2 className="mr-1.5 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    {isAgency && authenticated ? "Switch Brand" : "Brands · Agency"}
                </BaseButton>
            </div>

            {/*
             * Your own details are the ones retyped on every invoice, not just
             * on repeat ones, so this side wants the address book at least as
             * much as the other. It also squares the two columns up: with a
             * picker on one side only, Bill To's first field sat ~84px below
             * Bill From's.
             */}
            <PartyPicker kind="sender" onSaveDefault={handleSaveDefault} />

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
                                        <Select
                                            value={field.value || undefined}
                                            onValueChange={field.onChange}
                                        >
                                            <FormControl>
                                                <SelectTrigger className="h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background transition-colors hover:border-slate-400 focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:hover:border-slate-600">
                                                    <SelectValue placeholder="Select state" />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent className="max-h-72">
                                                {INDIAN_STATES.map((state) => (
                                                    <SelectItem
                                                        key={state.code}
                                                        value={state.code}
                                                    >
                                                        {state.code} -{" "}
                                                        {state.name}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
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
            {brandsOpen && isAgency && authenticated && boundUserId && (
                <BrandsModal
                    key={`builder-brands-${boundUserId}`}
                    open={brandsOpen}
                    onOpenChange={setBrandsOpen}
                    expectedUserId={boundUserId}
                    onApplyBrand={handleApplyBrand}
                />
            )}
            {proModalOpen && (
                <ProModal
                    open={proModalOpen}
                    onOpenChange={setProModalOpen}
                />
            )}
        </section>
    );
};

export default BillFromSection;
