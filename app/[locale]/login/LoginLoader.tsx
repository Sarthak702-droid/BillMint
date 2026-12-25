"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

const LoginClient = dynamic(() => import("./LoginClient"), {
    ssr: false,
    loading: () => (
        <main className="flex min-h-[calc(100dvh-10rem)] items-center justify-center bg-background px-4 py-12">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading portal…
            </div>
        </main>
    ),
});

export default function LoginLoader() {
    return <LoginClient />;
}
