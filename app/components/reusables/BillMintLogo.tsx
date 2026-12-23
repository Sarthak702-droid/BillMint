import React from "react";

type BillMintLogoProps = {
    className?: string;
    showWordmark?: boolean;
};

/**
 * Minimalist inline SVG logo for BillMint:
 * a crisp geometric invoice silhouette framed by emerald corner-bracket
 * QR viewfinder marks, paired with the bold Bill + Mint wordmark.
 */
const BillMintLogo = ({
    className = "",
    showWordmark = true,
}: BillMintLogoProps) => {
    return (
        <span
            className={`inline-flex items-center gap-2.5 select-none ${className}`}
            aria-label="BillMint"
        >
            <svg
                width="32"
                height="32"
                viewBox="0 0 36 36"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="h-8 w-8 shrink-0"
                aria-hidden="true"
            >
                {/* Emerald corner-bracket QR viewfinder */}
                <path
                    d="M3 11V6C3 4.34315 4.34315 3 6 3H11"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <path
                    d="M25 3H30C31.6569 3 33 4.34315 33 6V11"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <path
                    d="M33 25V30C33 31.6569 31.6569 33 30 33H25"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <path
                    d="M11 33H6C4.34315 33 3 31.6569 3 30V25"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />

                {/* Minimalist geometric invoice document */}
                <rect
                    x="10"
                    y="9"
                    width="16"
                    height="18"
                    rx="2.5"
                    className="stroke-[#0F172A] dark:stroke-slate-100"
                    strokeWidth="2.2"
                />
                <line
                    x1="14"
                    y1="14.5"
                    x2="22"
                    y2="14.5"
                    className="stroke-[#0F172A] dark:stroke-slate-100"
                    strokeWidth="2"
                    strokeLinecap="round"
                />
                <line
                    x1="14"
                    y1="19"
                    x2="20"
                    y2="19"
                    className="stroke-[#0F172A] dark:stroke-slate-100"
                    strokeWidth="2"
                    strokeLinecap="round"
                />
                {/* Emerald mint/verified accent dot */}
                <circle cx="21.5" cy="22.8" r="1.8" fill="#10B981" />
            </svg>

            {showWordmark && (
                <span className="text-xl font-extrabold tracking-tight leading-none">
                    <span className="text-[#0F172A] dark:text-slate-100">
                        Bill
                    </span>
                    <span className="text-[#10B981]">Mint</span>
                </span>
            )}
        </span>
    );
};

export default BillMintLogo;
