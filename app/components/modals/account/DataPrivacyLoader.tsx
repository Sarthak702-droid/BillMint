"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

const DataPrivacySection = dynamic(() => import("./DataPrivacySection"), {
    ssr: false,
    loading: () => (
        <section
            id="your-data"
            className="rounded-lg border border-border bg-card p-6"
            data-testid="dpdp-data-privacy-section"
        >
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading privacy &amp; data rights controls…
            </div>
        </section>
    ),
});

export default function DataPrivacyLoader({
    compact = false,
}: {
    compact?: boolean;
}) {
    return <DataPrivacySection compact={compact} />;
}
