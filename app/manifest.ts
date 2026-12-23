import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "BillMint — GST & UPI Invoice Generator",
        short_name: "BillMint",
        description:
            "Fast, private GST & UPI invoicing for India. Generate Tax Invoices and Bills of Supply with CGST/SGST/IGST splits and scannable UPI QR codes.",
        start_url: "/",
        display: "standalone",
        background_color: "#0F172A",
        theme_color: "#10B981",
        icons: [
            {
                src: "/assets/favicon/android-chrome-192x192.png",
                sizes: "192x192",
                type: "image/png",
            },
            {
                src: "/assets/favicon/android-chrome-512x512.png",
                sizes: "512x512",
                type: "image/png",
            },
            {
                src: "/assets/favicon/apple-touch-icon.png",
                sizes: "180x180",
                type: "image/png",
                purpose: "maskable",
            },
        ],
    };
}
