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
    const { invoicePdfLoading } = useInvoiceContext();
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
            <div className="pb-safe flex items-center gap-2 px-3 py-3">
                <MobilePreviewSheet>
                    <BaseButton
                        variant="outline"
                        // whitespace-nowrap: at 375px the buttons split the
                        // row and the labels wrapped inside a fixed-height
                        // button, so the second line was clipped.
                        className="flex-1 whitespace-nowrap"
                        size="lg"
                        disabled={invoicePdfLoading}
                    >
                        <Eye className="h-5 w-5" />
                        {_t("actions.preview")}
                    </BaseButton>
                </MobilePreviewSheet>

                <BaseButton
                    variant="outline"
                    size="icon"
                    className="h-11 w-11 shrink-0"
                    aria-label="Share on WhatsApp"
                    tooltipLabel="Share on WhatsApp"
                    onClick={handleShareWhatsApp}
                >
                    <MessageCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                </BaseButton>

                <BaseButton
                    variant="outline"
                    size="icon"
                    className="h-11 w-11 shrink-0"
                    aria-label="Print / Save PDF"
                    tooltipLabel="Print / Save PDF"
                    onClick={handlePrintSavePdf}
                >
                    <Printer className="h-5 w-5" />
                </BaseButton>

                <BaseButton
                    type="submit"
                    className="flex-1 whitespace-nowrap bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                    size="lg"
                    loading={invoicePdfLoading}
                    loadingText={_t("actions.generatePdfLoading")}
                >
                    <FileInput className="h-5 w-5" />
                    {_t("actions.generatePdf")}
                </BaseButton>
            </div>
        </div>
    );
};

export default MobileActionBar;
