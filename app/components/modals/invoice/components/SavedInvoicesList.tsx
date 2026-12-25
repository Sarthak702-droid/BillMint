"use client";

import React, { useEffect, useMemo, useState } from "react";

// ShadCn
import { Card, CardContent } from "@/components/ui/card";

// Components
import { BaseButton } from "@/app/components";
import { InvoiceStatusBadge } from "@/app/components/invoice/InvoiceStatusBadge";

// Contexts
import { useInvoiceContext } from "@/contexts/InvoiceContext";

// Helpers
import { formatDate, formatNumberWithCommas } from "@/lib/helpers";
import {
    getDaysOverdue,
    getEffectiveStatus,
    getLocalDayKey,
    type EffectiveInvoiceStatus,
} from "@/lib/invoiceTracker";

// Navigation
import { Link } from "@/i18n/navigation";

// Types
import { InvoiceType } from "@/types";

// Icons
import { toast } from "@/components/ui/use-toast";
import { Check, RotateCcw } from "lucide-react";

type SavedInvoicesListProps = {
    setModalState: React.Dispatch<React.SetStateAction<boolean>>;
};

type FilterTab = "all" | EffectiveInvoiceStatus;

const FILTER_TABS: { id: FilterTab; label: string }[] = [
    { id: "all", label: "All" },
    { id: "unpaid", label: "Unpaid" },
    { id: "overdue", label: "Overdue" },
    { id: "paid", label: "Paid" },
];

const SavedInvoicesList = ({ setModalState }: SavedInvoicesListProps) => {
    const {
        savedInvoices,
        onFormSubmit,
        deleteInvoice,
        updateInvoiceStatus,
        loadInvoiceIntoForm,
    } = useInvoiceContext();

    const [filter, setFilter] = useState<FilterTab>("all");
    const [dayKey, setDayKey] = useState(() => getLocalDayKey());

    useEffect(() => {
        const syncDay = () => {
            const next = getLocalDayKey();
            setDayKey((prev) => (prev === next ? prev : next));
        };
        const timer = window.setInterval(syncDay, 60_000);
        window.addEventListener("focus", syncDay);
        document.addEventListener("visibilitychange", syncDay);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", syncDay);
            document.removeEventListener("visibilitychange", syncDay);
        };
    }, []);

    const indexedInvoices = useMemo(() => {
        void dayKey;
        return savedInvoices.map((invoice, idx) => ({
            invoice,
            idx,
            effective: getEffectiveStatus(invoice),
            overdueDays: getDaysOverdue(invoice),
        }));
    }, [savedInvoices, dayKey]);

    const visibleInvoices = useMemo(() => {
        if (filter === "all") return indexedInvoices;
        return indexedInvoices.filter((item) => item.effective === filter);
    }, [indexedInvoices, filter]);

    const load = (selectedInvoice: InvoiceType) => {
        if (selectedInvoice) {
            loadInvoiceIntoForm(selectedInvoice);
            setModalState(false);
        }
    };

    const loadAndGeneratePdf = (selectedInvoice: InvoiceType) => {
        load(selectedInvoice);
        onFormSubmit(selectedInvoice);
    };

    return (
        <div className="space-y-3">
            {savedInvoices.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                        {FILTER_TABS.map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setFilter(tab.id)}
                                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                                    filter === tab.id
                                        ? "border-emerald-600 bg-emerald-600 text-white"
                                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    <Link
                        href="/invoices"
                        onClick={() => setModalState(false)}
                        className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                        Open full tracker →
                    </Link>
                </div>
            )}

            <div className="flex max-h-72 flex-col gap-3 overflow-y-auto pr-1">
                {visibleInvoices.map(({ invoice, idx, effective, overdueDays }) => (
                    <Card
                        key={`${invoice.details.invoiceNumber}-${idx}`}
                        className="rounded-lg border p-2.5 transition-colors hover:border-emerald-500/60"
                    >
                        <CardContent className="flex flex-col gap-3 p-1 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 space-y-1 text-sm">
                                <div className="flex flex-wrap items-center gap-2">
                                    <p className="font-semibold text-foreground">
                                        #{invoice.details.invoiceNumber}
                                    </p>
                                    <InvoiceStatusBadge
                                        status={effective}
                                        daysOverdue={overdueDays}
                                    />
                                </div>

                                <p className="truncate text-xs text-muted-foreground">
                                    {invoice.receiver.name || "Unnamed Client"} · Due{" "}
                                    {formatDate(invoice.details.dueDate, "en-IN")}
                                </p>

                                <p className="text-sm font-semibold tabular-nums text-foreground">
                                    {formatNumberWithCommas(
                                        Number(invoice.details.totalAmount)
                                    )}{" "}
                                    {invoice.details.currency}
                                </p>
                            </div>

                            <div className="flex flex-wrap gap-1.5 sm:flex-col sm:items-end">
                                <div className="flex gap-1.5">
                                    <BaseButton
                                        tooltipLabel="Load invoice details into the form"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => load(invoice)}
                                    >
                                        Load
                                    </BaseButton>

                                    <BaseButton
                                        tooltipLabel="Load invoice and generate PDF"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => loadAndGeneratePdf(invoice)}
                                    >
                                        PDF
                                    </BaseButton>
                                </div>

                                <div className="flex gap-1.5">
                                    {effective === "paid" ? (
                                        <BaseButton
                                            tooltipLabel="Mark as Unpaid"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() =>
                                                void updateInvoiceStatus(invoice.details.invoiceNumber, "unpaid").then((r) => { if (!r.ok) toast({ variant: "destructive", title: "Update failed", description: r.error }); })
                                            }
                                        >
                                            <RotateCcw className="h-3.5 w-3.5" />
                                            Unpaid
                                        </BaseButton>
                                    ) : (
                                        <BaseButton
                                            tooltipLabel="Mark as Paid"
                                            variant="ghost"
                                            size="sm"
                                            className="text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                                            onClick={() =>
                                                void updateInvoiceStatus(invoice.details.invoiceNumber, "paid").then((r) => { if (!r.ok) toast({ variant: "destructive", title: "Update failed", description: r.error }); })
                                            }
                                        >
                                            <Check className="h-3.5 w-3.5" />
                                            Mark Paid
                                        </BaseButton>
                                    )}

                                    <BaseButton
                                        variant="destructive"
                                        size="sm"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            void deleteInvoice(invoice.details.invoiceNumber).then((r) => { if (!r.ok) toast({ variant: "destructive", title: "Delete failed", description: r.error }); });
                                        }}
                                    >
                                        Delete
                                    </BaseButton>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                ))}

                {visibleInvoices.length === 0 && (
                    <div className="rounded-lg border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
                        {savedInvoices.length === 0
                            ? "No saved invoices yet. Save an invoice to track Paid / Unpaid / Overdue status."
                            : "No invoices match this filter."}
                    </div>
                )}
            </div>
        </div>
    );
};

export default SavedInvoicesList;
