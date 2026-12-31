"use client";

import { useEffect } from "react";

// RHF
import { FieldArrayWithId, useFormContext, useWatch } from "react-hook-form";

// DnD
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// ShadCn
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Components
import { BaseButton, FormInput, FormTextarea } from "@/app/components";

// Contexts
import { useTranslationContext } from "@/contexts/TranslationContext";

// Utils
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/helpers";

// Icons
import { ChevronDown, ChevronUp, GripVertical, Trash2 } from "lucide-react";

// Types
import { ItemType, NameType } from "@/types";

const SAC_QUICK_PICKS = [
    { code: "998314", label: "IT/Dev" },
    { code: "998313", label: "Design" },
    { code: "998311", label: "Consulting" },
    { code: "998391", label: "Photo/Video" },
    { code: "998361", label: "Marketing" },
] as const;

type SingleItemProps = {
    name: NameType;
    index: number;
    fields: ItemType[];
    field: FieldArrayWithId<ItemType>;
    moveFieldUp: (index: number) => void;
    moveFieldDown: (index: number) => void;
    removeField: (index: number) => void;
};

const SingleItem = ({
    name,
    index,
    fields,
    field,
    moveFieldUp,
    moveFieldDown,
    removeField,
}: SingleItemProps) => {
    const { control, setValue } = useFormContext();

    const { _t } = useTranslationContext();

    // Items
    const itemName = useWatch({
        name: `${name}[${index}].name`,
        control,
    });

    const rate = useWatch({
        name: `${name}[${index}].unitPrice`,
        control,
    });

    const quantity = useWatch({
        name: `${name}[${index}].quantity`,
        control,
    });

    const total = useWatch({
        name: `${name}[${index}].total`,
        control,
    });

    const hsnSac = useWatch({
        name: `${name}[${index}].hsnSac`,
        control,
    });

    // Currency & document type
    const currency = useWatch({
        name: `details.currency`,
        control,
    });

    const documentType = useWatch({
        name: `details.documentType`,
        control,
    });
    const isBillOfSupply = documentType === "bill_of_supply";

    const formattedTotal =
        currency === "INR"
            ? formatINR(Number(total || 0))
            : `${total} ${currency}`;

    useEffect(() => {
        // Calculate total when rate or quantity changes
        if (rate != undefined && quantity != undefined) {
            const calculatedTotal = (rate * quantity).toFixed(2);
            setValue(`${name}[${index}].total`, calculatedTotal);
        }
    }, [rate, quantity, index, name, setValue]);

    // DnD
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: field.id });

    const style = {
        transition,
        transform: CSS.Transform.toString(transform),
    };

    const boxDragClasses = isDragging
        ? "z-10 border-emerald-500/60 bg-muted shadow-md"
        : "border-border/80 bg-background hover:border-border";

    const gripDragClasses = isDragging
        ? "opacity-0 group-hover:opacity-100 transition-opacity cursor-grabbing"
        : "cursor-grab";

    return (
        <div
            ref={setNodeRef}
            style={style}
            {...attributes}
            className={cn(
                "group my-2 flex cursor-default flex-col gap-y-5 rounded-xl border p-3 transition-colors",
                boxDragClasses
            )}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                {itemName ? (
                    <p className="font-medium">
                        #{index + 1} - {itemName}
                    </p>
                ) : (
                    <p className="font-medium text-muted-foreground">
                        Item #{index + 1}
                    </p>
                )}

                <div className="flex items-center gap-1.5">
                    {/* Drag and Drop Handle */}
                    <button
                        type="button"
                        aria-label="Drag to reorder item"
                        className={cn(
                            gripDragClasses,
                            "flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        )}
                        {...listeners}
                    >
                        <GripVertical className="h-4 w-4" />
                    </button>

                    {/* Up Button */}
                    <BaseButton
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 text-muted-foreground hover:text-foreground"
                        aria-label="Move item up"
                        tooltipLabel="Move the item up"
                        onClick={() => moveFieldUp(index)}
                        disabled={index === 0}
                    >
                        <ChevronUp className="h-4 w-4" />
                    </BaseButton>

                    {/* Down Button */}
                    <BaseButton
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 text-muted-foreground hover:text-foreground"
                        aria-label="Move item down"
                        tooltipLabel="Move the item down"
                        onClick={() => moveFieldDown(index)}
                        disabled={index === fields.length - 1}
                    >
                        <ChevronDown className="h-4 w-4" />
                    </BaseButton>
                </div>
            </div>
            {/*
             * Name spans the full row on phones; quantity and rate share a row
             * beneath it. From sm up all four sit on one 12-column line.
             */}
            <div
                // Container query: a 12-column grid cannot fit the ~420px desktop rail.
                className="grid grid-cols-2 gap-x-3 gap-y-4 @xl:grid-cols-12"
                key={index}
            >
                <div className="col-span-2 min-w-0 @xl:col-span-5">
                    <FormInput
                        name={`${name}[${index}].name`}
                        label={_t("form.steps.lineItems.name")}
                        placeholder="Item name"
                        vertical
                    />
                </div>

                <div className="min-w-0 @xl:col-span-2">
                    <FormInput
                        name={`${name}[${index}].quantity`}
                        type="number"
                        label={_t("form.steps.lineItems.quantity")}
                        placeholder={_t("form.steps.lineItems.quantity")}
                        vertical
                    />
                </div>

                <div className="min-w-0 @xl:col-span-2">
                    <FormInput
                        name={`${name}[${index}].unitPrice`}
                        type="number"
                        label={_t("form.steps.lineItems.rate")}
                        labelHelper={`(${currency})`}
                        placeholder={_t("form.steps.lineItems.rate")}
                        vertical
                    />
                </div>

                <div className="col-span-2 flex min-w-0 flex-col gap-2 @xl:col-span-3">
                    <Label>{_t("form.steps.lineItems.total")}</Label>
                    <Input
                        value={formattedTotal}
                        readOnly
                        placeholder="Item total"
                        className="w-full border-none bg-transparent px-0 text-lg font-medium tabular-nums"
                    />
                </div>
            </div>
            {!isBillOfSupply && (
                <div className="flex flex-col gap-2">
                    <div className="max-w-xs">
                        <FormInput
                            name={`${name}[${index}].hsnSac`}
                            label="HSN / SAC"
                            placeholder="e.g. 998314"
                            vertical
                        />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {SAC_QUICK_PICKS.map((pick) => {
                            const isActive =
                                String(hsnSac ?? "").trim() === pick.code;
                            return (
                                <button
                                    key={pick.code}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() =>
                                        setValue(
                                            `${name}[${index}].hsnSac`,
                                            pick.code,
                                            {
                                                shouldDirty: true,
                                                shouldTouch: true,
                                            }
                                        )
                                    }
                                    className={cn(
                                        "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
                                        isActive
                                            ? "border-emerald-600/40 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300"
                                            : "border-border bg-muted/40 text-muted-foreground hover:border-emerald-500/40 hover:bg-emerald-50/70 hover:text-emerald-800 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300"
                                    )}
                                >
                                    <span className="tabular-nums">
                                        {pick.code}
                                    </span>{" "}
                                    {pick.label}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
            <FormTextarea
                name={`${name}[${index}].description`}
                label={_t("form.steps.lineItems.description")}
                placeholder="Item description"
            />
            {/* Not allowing deletion for first item when there is only 1 item */}
            {fields.length > 1 && (
                <div>
                    <BaseButton
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => removeField(index)}
                    >
                        <Trash2 className="h-4 w-4" />
                        {_t("form.steps.lineItems.removeItem")}
                    </BaseButton>
                </div>
            )}
        </div>
    );
};

export default SingleItem;
