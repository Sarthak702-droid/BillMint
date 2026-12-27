import type { ReactNode } from "react";
import { Inter } from "next/font/google";

import {
    alexBrush,
    dancingScript,
    greatVibes,
    parisienne,
} from "@/lib/fonts";

const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
    display: "swap",
});

export default function LiveInvoiceLayout({
    children,
}: {
    children: ReactNode;
}) {
    const fontClasses = [
        inter.variable,
        dancingScript.variable,
        parisienne.variable,
        greatVibes.variable,
        alexBrush.variable,
    ].join(" ");

    return (
        <html lang="en" className={fontClasses}>
            <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased print:bg-white">
                {children}
            </body>
        </html>
    );
}
