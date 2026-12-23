import { ImageResponse } from "next/og";

import { getMessages } from "@/i18n/messages";

/**
 * Open Graph card, generated dynamically for BillMint.
 */
export const alt = "BillMint — Free GST & UPI invoice generator for India";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    const messages = await getMessages(locale);
    const meta = (messages as Record<string, Record<string, string>>)?.meta ?? {};

    const title = meta.ogTitle ?? "Free GST & UPI Invoice Generator";
    const description =
        meta.ogDescription ??
        "CGST/SGST/IGST splits, HSN/SAC, UPI QR codes & WhatsApp share. Instant A4 PDF, no account.";

    return new ImageResponse(
        (
            <div
                style={{
                    height: "100%",
                    width: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    background: "#0F172A",
                    padding: 72,
                    fontFamily: "system-ui, sans-serif",
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                    <div
                        style={{
                            width: 58,
                            height: 58,
                            borderRadius: 14,
                            background: "#10B981",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "#0F172A",
                            fontSize: 34,
                            fontWeight: 800,
                        }}
                    >
                        B
                    </div>
                    <div
                        style={{
                            display: "flex",
                            fontSize: 38,
                            fontWeight: 800,
                            letterSpacing: "-0.02em",
                        }}
                    >
                        <span style={{ color: "#F8FAFC" }}>Bill</span>
                        <span style={{ color: "#10B981" }}>Mint</span>
                    </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                    <div
                        style={{
                            color: "#F8FAFC",
                            fontSize: 64,
                            fontWeight: 800,
                            lineHeight: 1.1,
                            maxWidth: 960,
                        }}
                    >
                        {title}
                    </div>
                    <div
                        style={{
                            color: "#94A3B8",
                            fontSize: 30,
                            lineHeight: 1.35,
                            maxWidth: 900,
                        }}
                    >
                        {description}
                    </div>
                </div>

                <div
                    style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 16,
                        color: "#10B981",
                        fontSize: 24,
                        fontWeight: 600,
                    }}
                >
                    <span>Tax Invoice</span>
                    <span style={{ color: "#475569" }}>•</span>
                    <span>Bill of Supply</span>
                    <span style={{ color: "#475569" }}>•</span>
                    <span>UPI QR</span>
                    <span style={{ color: "#475569" }}>•</span>
                    <span>Private &amp; Local</span>
                </div>
            </div>
        ),
        size
    );
}
