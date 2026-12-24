"use client";

import { Badge } from "@/components/ui/badge";
import type { EffectiveInvoiceStatus } from "@/lib/invoiceTracker";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  PieChart,
} from "lucide-react";

const STATUS_META: Record<
  EffectiveInvoiceStatus,
  {
    label: string;
    className: string;
    Icon: typeof CheckCircle2;
  }
> = {
  paid: {
    label: "Paid",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300",
    Icon: CheckCircle2,
  },
  overdue: {
    label: "Overdue",
    className:
      "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-50 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300",
    Icon: AlertTriangle,
  },
  unpaid: {
    label: "Unpaid",
    className:
      "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-50 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300",
    Icon: Clock,
  },
  partial: {
    label: "Partial",
    className:
      "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-50 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-300",
    Icon: PieChart,
  },
  draft: {
    label: "Draft",
    className:
      "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300",
    Icon: FileEdit,
  },
};

export function InvoiceStatusBadge({
  status,
  daysOverdue = 0,
  className,
}: {
  status: EffectiveInvoiceStatus;
  daysOverdue?: number;
  className?: string;
}) {
  const { label, className: tone, Icon } = STATUS_META[status];
  const text =
    status === "overdue" && daysOverdue > 0
      ? `Overdue · ${daysOverdue}d`
      : label;

  return (
    <Badge
      variant="outline"
      className={cn("gap-1 font-medium whitespace-nowrap", tone, className)}
    >
      <Icon className="h-3 w-3 shrink-0" />
      {text}
    </Badge>
  );
}
