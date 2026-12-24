"use client";

// Next Intl
import { Link } from "@/i18n/navigation";

const BaseFooter = () => {
    return (
        // pb clears the sticky MobileActionBar, which only renders below xl
        <footer className="print-hidden border-t border-border">
            <div className="container flex flex-col items-center justify-between gap-3 py-6 pb-28 text-sm text-muted-foreground sm:flex-row xl:pb-6">
                <p>BillMint — Fast, private GST &amp; UPI invoicing for India.</p>

                <nav className="flex items-center gap-5" aria-label="Footer navigation">
                    <Link
                        href="/invoices"
                        className="font-medium text-foreground underline-offset-4 transition-colors hover:text-emerald-700 hover:underline dark:hover:text-emerald-400"
                    >
                        Invoices
                    </Link>
                    <Link
                        href="/guide"
                        className="font-medium text-foreground underline-offset-4 transition-colors hover:text-emerald-700 hover:underline dark:hover:text-emerald-400"
                    >
                        Guide
                    </Link>
                    <Link
                        href="/tools"
                        className="font-medium text-foreground underline-offset-4 transition-colors hover:text-emerald-700 hover:underline dark:hover:text-emerald-400"
                    >
                        Free Tools
                    </Link>
                    <Link
                        href="/pricing"
                        className="font-medium text-foreground underline-offset-4 transition-colors hover:text-emerald-700 hover:underline dark:hover:text-emerald-400"
                    >
                        Pricing
                    </Link>
                </nav>
            </div>
        </footer>
    );
};

export default BaseFooter;
