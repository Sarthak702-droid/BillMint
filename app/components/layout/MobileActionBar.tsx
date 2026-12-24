"use client";

// RHF
import { useFormContext } from "react-hook-form";

// ShadCn
import { toast } from "@/components/ui/use-toast";

// Components
import { BaseButton, MobilePreviewSheet } from "@/app/components";

// Contexts
import { useInvoiceContext } from "@/contexts/InvoiceContext";
import { useTranslationContext } from "@/contexts/TranslationContext";

// Helpers
import { buildWhatsAppShareUrl } from "@/lib/helpers";

// Types
import { InvoiceType } from "@/types";

// Icons
import { Eye, FileInput, MessageCircle, Printer } from "lucide-react";

/**
 * Sticky bottom bar shown below xl, holding the primary actions on a phone:
 * preview, WhatsApp share, print/save PDF, and generate PDF.
 *
 * Rendered inside the <form> so the submit button drives it natively. It is
 * `fixed`, so its position in the DOM has no bearing on layout.
 */
const MobileActionBar = () => {
    const { invoicePdfLoading, warmPdfBrowser } = useInvoiceContext();
    const { getValues } = useFormContext<InvoiceType>();

    const { _t } = useTranslationContext();

    const handleShareWhatsApp = () => {
        const url = buildWhatsAppShareUrl(getValues());
        window.open(url, "_blank", "noopener,noreferrer");
        toast({
            title: "WhatsApp opened",
            description: "Please attach your downloaded PDF before sending.",
        });
    };

    const handlePrintSavePdf = () => {
        window.print();
    };

    return (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 xl:hidden">
            <div className="pb-safe flex items-center gap-2 px-3 py-2.5">
                <MobilePreviewSheet>
                    <BaseButton
                        variant="outline"
                        className="flex-1 whitespace-nowrap px-3 text-sm"
                        size="default"
                        disabled={invoicePdfLoading}
                    >
                        <Eye className="h-4 w-4 shrink-0" />
                        {_t("actions.preview")}
                    </BaseButton>
                </MobilePreviewSheet>

                <BaseButton
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 shrink-0"
                    aria-label="Share on WhatsApp"
                    tooltipLabel="Share on WhatsApp"
                    onClick={handleShareWhatsApp}
                >
                    <MessageCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                </BaseButton>

                <BaseButton
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 shrink-0"
                    aria-label="Print / Save PDF"
                    tooltipLabel="Print / Save PDF"
                    onClick={handlePrintSavePdf}
                >
                    <Printer className="h-4 w-4" />
                </BaseButton>

                <BaseButton
                    type="submit"
                    variant="brand"
                    className="flex-1 whitespace-nowrap px-3 text-sm"
                    size="default"
                    onPointerDown={warmPdfBrowser}
                    onFocus={warmPdfBrowser}
                    loading={invoicePdfLoading}
                    loadingText={_t("actions.generatePdfLoading")}
                >
                    <FileInput className="h-4 w-4 shrink-0" />
                    {_t("actions.generatePdf")}
                </BaseButton>
            </div>
        </div>
    );
};

export default MobileActionBar;
