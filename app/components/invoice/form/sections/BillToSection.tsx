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

// Components
import {
    BaseButton,
    PartyPicker,
    FormCustomInput,
    FormInput,
    Subheading,
} from "@/app/components";

// Contexts
import { useTranslationContext } from "@/contexts/TranslationContext";

// Helpers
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
import { Plus } from "lucide-react";

const BillToSection = () => {
    const { control, getValues, setValue } = useFormContext();

    const { _t } = useTranslationContext();

    const documentType = useWatch({
        name: "details.documentType",
        control,
    });
    const receiverGstin = useWatch({
        name: "receiver.gstin",
        control,
    });
    const detectedStateCode = stateFromGstin(receiverGstin);
    const detectedStateLabel = detectedStateCode
        ? getStateLabel(detectedStateCode)
        : null;
    const isBillOfSupply = documentType === "bill_of_supply";

    const CUSTOM_INPUT_NAME = "receiver.customInputs";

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
            <Subheading>{_t("form.steps.fromAndTo.billTo")}:</Subheading>

            {/* Save this client, or fill the fields from one saved before. */}
            <PartyPicker kind="receiver" />

            <FormInput
                name="receiver.name"
                label={_t("form.steps.fromAndTo.name")}
                placeholder="Receiver name"
            />
            {!isBillOfSupply && (
                <>
                    <div className="flex flex-col gap-1">
                        <FormInput
                            name="receiver.gstin"
                            label="GSTIN"
                            placeholder="27AABCU9603R1ZM"
                            maxLength={15}
                            className="uppercase tracking-wide"
                            onChange={(e) => {
                                const next = e.target.value
                                    .toUpperCase()
                                    .replace(/[^A-Z0-9]/g, "")
                                    .slice(0, 15);
                                setValue("receiver.gstin", next, {
                                    shouldDirty: true,
                                    shouldValidate: true,
                                });
                                const detectedState = stateFromGstin(next);
                                if (detectedState) {
                                    const prevReceiverState =
                                        getValues("receiver.stateCode");
                                    const currentPos = getValues(
                                        "details.placeOfSupply"
                                    );
                                    setValue(
                                        "receiver.stateCode",
                                        detectedState,
                                        {
                                            shouldDirty: true,
                                        }
                                    );
                                    if (
                                        !currentPos ||
                                        currentPos === prevReceiverState
                                    ) {
                                        setValue(
                                            "details.placeOfSupply",
                                            detectedState,
                                            { shouldDirty: true }
                                        );
                                    }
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
                        name="receiver.stateCode"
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
                                                onChange={(e) => {
                                                    const nextState =
                                                        e.target.value;
                                                    const prevReceiverState =
                                                        field.value;
                                                    const currentPos =
                                                        getValues(
                                                            "details.placeOfSupply"
                                                        );
                                                    field.onChange(nextState);
                                                    if (
                                                        nextState &&
                                                        (!currentPos ||
                                                            currentPos ===
                                                                prevReceiverState)
                                                    ) {
                                                        setValue(
                                                            "details.placeOfSupply",
                                                            nextState,
                                                            {
                                                                shouldDirty: true,
                                                            }
                                                        );
                                                    }
                                                }}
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
                name="receiver.address"
                label={_t("form.steps.fromAndTo.address")}
                placeholder="Receiver address"
            />
            <FormInput
                name="receiver.zipCode"
                label={_t("form.steps.fromAndTo.zipCode")}
                placeholder="Receiver zip code"
            />
            <FormInput
                name="receiver.city"
                label={_t("form.steps.fromAndTo.city")}
                placeholder="Receiver city"
            />
            <FormInput
                name="receiver.country"
                label={_t("form.steps.fromAndTo.country")}
                placeholder="Receiver country"
            />
            <FormInput
                name="receiver.email"
                label={_t("form.steps.fromAndTo.email")}
                placeholder="Receiver email"
            />
            <FormInput
                name="receiver.phone"
                label={_t("form.steps.fromAndTo.phone")}
                placeholder="Receiver phone number"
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
                tooltipLabel="Add custom input to receiver"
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

export default BillToSection;
