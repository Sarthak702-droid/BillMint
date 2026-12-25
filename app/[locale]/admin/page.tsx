import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import AdminDashboardClient from "./AdminDashboardClient";

export const metadata: Metadata = {
    title: "Admin Console | BillMint",
    description:
        "Manage your BillMint subscription, workspace settings, security audit logs, and role permissions.",
    robots: { index: false, follow: false },
};

export default async function AdminPage(props: {
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await props.params;
    setRequestLocale(locale);
    return <AdminDashboardClient />;
}
