import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import LoginLoader from "./LoginLoader";

export const metadata: Metadata = {
    title: "Login | BillMint",
    description:
        "Sign in to BillMint as a Workspace Admin or invited Team User.",
    robots: { index: false, follow: false },
};

export default async function LoginPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    return <LoginLoader />;
}
