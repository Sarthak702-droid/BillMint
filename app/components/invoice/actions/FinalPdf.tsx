"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

// RHF
import { useFormContext } from "react-hook-form";

// ShadCn
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { toast } from "@/components/ui/use-toast";

// Components
import { BaseButton, SendPdfToEmailModal, Subheading } from "@/app/components";

// Hooks
import { useEntitlement } from "@/hooks/useEntitlement";

// Contexts
import { useInvoiceContext } from "@/contexts/InvoiceContext";
import { useTranslationContext } from "@/contexts/TranslationContext";

// Helpers
import { buildWhatsAppShareUrl } from "@/lib/helpers";

// Types
import { InvoiceType } from "@/types";

// Icons
import {
    BookmarkIcon,
    Crown,
    DownloadCloudIcon,
    Eye,
    FileText,
    Mail,
    MessageCircle,
    MoveLeft,
    Printer,
} from "lucide-react";

const ProModal = dynamic(
    () => import("@/app/components/modals/pro/ProModal"),
    { ssr: false }
);

export default function FinalPdf() {
    const [proModalOpen, setProModalOpen] = useState(false);
    const { capabilities } = useEntitlement();
    const hideWatermark = capabilities.remove_watermark;
    const {
        pdfUrl,
        removeFinalPdf,
        previewPdfInTab,
        downloadPdf,
        printPdf,
        saveInvoice,
        sendPdfToMail,
    } = useInvoiceContext();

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

    return (
        <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <Subheading>{_t("actions.finalPdf")}:</Subheading>
                <BaseButton variant="ghost" size="sm" onClick={removeFinalPdf}>
                    <MoveLeft className="h-4 w-4" />
                    {_t("actions.backToLivePreview")}
                </BaseButton>
            </div>

            {/* Primary actions */}
            <div className="my-1 flex flex-col gap-2">
                <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
                    <BaseButton
                        tooltipLabel={_t("actions.downloadTooltip")}
                        onClick={downloadPdf}
                        size="sm"
                        variant="brand"
                        className="w-full sm:w-auto"
                    >
                        <DownloadCloudIcon className="h-4 w-4" />
                        {_t("actions.download")}
                    </BaseButton>

                    <BaseButton
                        tooltipLabel="Share on WhatsApp"
                        onClick={handleShareWhatsApp}
                        size="sm"
                        variant="outline"
                        className="w-full border-emerald-600/30 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-400 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 sm:w-auto"
                    >
                        <MessageCircle className="h-4 w-4" />
                        Share on WhatsApp
                    </BaseButton>
                </div>

                {/* Secondary actions */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
                    <BaseButton
                        tooltipLabel={_t("actions.previewInTabTooltip")}
                        onClick={previewPdfInTab}
                        size="sm"
                        variant="ghost"
                    >
                        <Eye className="h-4 w-4" />
                        {_t("actions.previewInTab")}
                    </BaseButton>

                    <BaseButton
                        tooltipLabel={_t("actions.printTooltip")}
                        onClick={printPdf}
                        size="sm"
                        variant="ghost"
                    >
                        <Printer className="h-4 w-4" />
                        {_t("actions.print")}
                    </BaseButton>

                    <BaseButton
                        tooltipLabel={_t("actions.saveTooltip")}
                        onClick={saveInvoice}
                        size="sm"
                        variant="ghost"
                    >
                        <BookmarkIcon className="h-4 w-4" />
                        {_t("actions.save")}
                    </BaseButton>

                    <SendPdfToEmailModal sendPdfToMail={sendPdfToMail}>
                        <BaseButton
                            tooltipLabel={_t("actions.sendToMailTooltip")}
                            size="sm"
                            variant="ghost"
                        >
                            <Mail className="h-4 w-4" />
                            {_t("actions.sendToMail")}
                        </BaseButton>
                    </SendPdfToEmailModal>
                </div>
            </div>

            {!hideWatermark && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs print:hidden">
                    <span className="text-muted-foreground">
                        PDF includes BillMint Free Plan watermark
                    </span>
                    <button
                        type="button"
                        onClick={() => setProModalOpen(true)}
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                        <Crown className="h-3.5 w-3.5" />
                        Remove Watermark
                    </button>
                </div>
            )}

            {proModalOpen && (
                <ProModal
                    open={proModalOpen}
                    onOpenChange={setProModalOpen}
                    defaultPlan="founding_lifetime"
                />
            )}

            {/*
             * Mobile browsers (Safari in particular) routinely refuse to render
             * a PDF inside an iframe, and a fixed 1:1.4 aspect ratio at full
             * width is very tall on a phone. Below md, offer an explicit
             * "Open PDF" affordance instead of an iframe that may render blank.
             */}
            <div className="mt-3 md:hidden">
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
                    <FileText className="h-8 w-8 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                        {_t("actions.pdfReady")}
                    </p>
                    <BaseButton onClick={previewPdfInTab}>
                        <Eye className="h-4 w-4" />
                        {_t("actions.openPdf")}
                    </BaseButton>
                </div>
            </div>

            <div className="mt-3 hidden md:block">
                <AspectRatio ratio={1 / 1.4}>
                    <iframe
                        title={_t("actions.finalPdf")}
                        className="h-full w-full rounded-xl border border-border"
                        src={`${pdfUrl}#toolbar=0`}
                    />
                </AspectRatio>
            </div>
        </>
    );
}
