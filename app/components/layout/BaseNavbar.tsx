"use client";

import { Link, usePathname } from "@/i18n/navigation";
import { useFormContext, useWatch } from "react-hook-form";
import { Crown, Download, LogIn, ShieldCheck, UserCheck } from "lucide-react";

// Contexts
import { useInvoiceContext } from "@/contexts/InvoiceContext";

// Hooks
import { useEntitlement } from "@/hooks/useEntitlement";

// Components
import BaseButton from "@/app/components/reusables/BaseButton";
import BillMintLogo from "@/app/components/reusables/BillMintLogo";
import ThemeSwitcher from "@/app/components/reusables/ThemeSwitcher";

// Types
import { InvoiceType } from "@/types";

type DocumentType = "tax_invoice" | "bill_of_supply";

const BaseNavbar = () => {
    const pathname = usePathname();
    const isBuilderRoute = pathname === "/";

    const { invoicePdfLoading, warmPdfBrowser } = useInvoiceContext();
    const {
        isPro,
        isAgency,
        authenticated,
        portalRole,
        isTeamMember,
        subscriptionState,
    } = useEntitlement();

    const isPaidAdmin = isPro && portalRole === "admin";
    const isInvitedUser = isTeamMember || portalRole === "user";
    const showPublicPricingLink = !isInvitedUser && !isPaidAdmin;

    // Guard gracefully if rendered outside FormProvider
    const formContext = useFormContext<InvoiceType>();
    const documentType = useWatch({
        control: formContext?.control,
        name: "details.documentType",
    }) as DocumentType | undefined;

    const isGst = documentType !== "bill_of_supply";

    const handleDownloadPdf = () => {
        if (!isBuilderRoute) return;
        const form = document.getElementById(
            "billmint-invoice-form"
        ) as HTMLFormElement | null;
        if (form) {
            if (typeof form.requestSubmit === "function") {
                form.requestSubmit();
                return;
            }
            const submitBtn = form.querySelector<HTMLButtonElement>(
                'button[type="submit"]'
            );
            if (submitBtn) {
                submitBtn.click();
            }
        }
    };

    return (
        <header className="print-hidden sticky top-0 z-50 border-b border-border bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
            <nav className="container flex h-16 items-center justify-between gap-1.5 sm:gap-3">
                <div className="flex items-center gap-6">
                    <Link href="/" className="flex shrink-0 items-center">
                        <BillMintLogo />
                    </Link>

                    <div className="hidden items-center gap-3 sm:flex">
                        <Link
                            href="/invoices"
                            className={`inline-flex min-h-9 items-center px-2 py-1.5 text-sm font-medium transition-colors hover:text-foreground ${
                                pathname?.startsWith("/invoices")
                                    ? "text-foreground"
                                    : "text-muted-foreground"
                            }`}
                        >
                            Invoices
                        </Link>
                        <Link
                            href="/tools"
                            className={`inline-flex min-h-9 items-center px-2 py-1.5 text-sm font-medium transition-colors hover:text-foreground ${
                                pathname?.startsWith("/tools")
                                    ? "text-foreground"
                                    : "text-muted-foreground"
                            }`}
                        >
                            Tools
                        </Link>
                        {showPublicPricingLink && (
                            <Link
                                href="/pricing"
                                className={`inline-flex min-h-9 items-center px-2 py-1.5 text-sm font-medium transition-colors hover:text-foreground ${
                                    pathname?.startsWith("/pricing")
                                        ? "text-foreground"
                                        : "text-muted-foreground"
                                }`}
                            >
                                Pricing
                            </Link>
                        )}
                        {authenticated && portalRole === "admin" && (
                            <Link
                                href="/admin"
                                className={`inline-flex min-h-9 items-center gap-1.5 px-2 py-1.5 text-sm font-medium transition-colors hover:text-foreground ${
                                    pathname?.startsWith("/admin")
                                        ? "text-foreground"
                                        : "text-muted-foreground"
                                }`}
                            >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Admin
                            </Link>
                        )}
                    </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
                    <Link
                        href="/invoices"
                        className={`inline-flex min-h-9 items-center rounded-md px-1.5 py-1 text-xs font-medium transition-colors hover:text-foreground sm:hidden ${
                            pathname?.startsWith("/invoices")
                                ? "bg-muted text-foreground"
                                : "text-muted-foreground"
                        }`}
                    >
                        Invoices
                    </Link>
                    {authenticated && portalRole === "admin" && (
                        <Link
                            href="/admin"
                            className={`inline-flex min-h-9 items-center rounded-md px-1.5 py-1 text-xs font-medium transition-colors hover:text-foreground sm:hidden ${
                                pathname?.startsWith("/admin")
                                    ? "bg-muted text-foreground"
                                    : "text-muted-foreground"
                            }`}
                        >
                            Admin
                        </Link>
                    )}

                    {/* Quiet read-only status indicator (form owns the single toggle) */}
                    {isBuilderRoute && formContext && (
                        <span
                            className="hidden items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs font-medium text-muted-foreground md:inline-flex"
                            aria-live="polite"
                        >
                            <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                    isGst
                                        ? "bg-emerald-500"
                                        : "bg-slate-400 dark:bg-slate-500"
                                }`}
                                aria-hidden="true"
                            />
                            {isGst ? "GST Tax Invoice" : "Bill of Supply"}
                        </span>
                    )}

                    {/* Invited Team Users never see Pricing/Crown upsells */}
                    {isInvitedUser && authenticated ? (
                        <span className="hidden items-center gap-1 rounded-full border border-border bg-muted/70 px-2.5 py-1 text-xs font-medium text-muted-foreground sm:inline-flex">
                            <UserCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            Team User
                        </span>
                    ) : (
                        isPro && (
                            <Link
                                href="/admin"
                                aria-label={`Current plan: ${isAgency ? "Agency" : "Pro"}`}
                                className={`hidden items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors sm:inline-flex ${
                                    subscriptionState === "grace" ||
                                    subscriptionState === "expiring_soon"
                                        ? "border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300"
                                        : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                                }`}
                            >
                                <Crown className="h-3 w-3" />
                                {isAgency ? "Agency" : "Pro"}
                            </Link>
                        )
                    )}

                    {!authenticated && (
                        <Link
                            href="/login"
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted sm:px-2.5"
                        >
                            <LogIn className="h-3.5 w-3.5" />
                            Login
                        </Link>
                    )}

                    <ThemeSwitcher />

                    {isBuilderRoute && (
                        <BaseButton
                            type="button"
                            variant="brand"
                            onClick={handleDownloadPdf}
                            onMouseEnter={warmPdfBrowser}
                            onFocus={warmPdfBrowser}
                            loading={invoicePdfLoading}
                            aria-label="Download PDF"
                            size="sm"
                        >
                            <Download className="h-4 w-4" />
                            <span className="hidden sm:inline">
                                Download PDF
                            </span>
                        </BaseButton>
                    )}
                </div>
            </nav>
        </header>
    );
};

export default BaseNavbar;
