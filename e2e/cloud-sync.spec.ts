import { expect, test } from "@playwright/test";

const REMOTE_PHONE_INVOICE = {
    sender: {
        name: "Studio Cloud India",
        address: "100 Feet Road",
        zipCode: "560038",
        city: "Bengaluru",
        country: "India",
        email: "billing@studiocloud.in",
        phone: "9876500000",
        gstin: "29AABCS1234F1Z5",
        stateCode: "29",
    },
    receiver: {
        name: "Mobile Sync Client LLP",
        address: "BKC Tower",
        zipCode: "400051",
        city: "Mumbai",
        country: "India",
        email: "ap@mobilesync.in",
        phone: "9820012345",
        gstin: "27AABCM9999B1Z2",
        stateCode: "27",
    },
    details: {
        invoiceNumber: "INV-PHONE-202",
        invoiceDate: "2026-12-10",
        dueDate: "2026-12-25",
        currency: "INR",
        language: "English",
        documentType: "tax_invoice",
        placeOfSupply: "27",
        taxMode: "inter",
        items: [
            {
                name: "Mobile Retainer Sprint",
                hsnSac: "998314",
                quantity: 1,
                unitPrice: 40000,
                total: 40000,
            },
        ],
        taxDetails: {
            amount: 18,
            amountType: "percentage",
            taxID: "GST",
        },
        subTotal: 40000,
        totalAmount: 47200,
        totalAmountInWords: "Forty Seven Thousand Two Hundred",
        paymentTerms: "Net 15",
        paymentStatus: "unpaid",
        paidAmount: 0,
        paidAt: "",
        savedAtMs: Date.now() - 5_000,
        pdfTemplate: 1,
    },
};

test.describe("Cloud Sync across laptop & phone (Step 4)", () => {
    test("API rejects unauthenticated sync pull/push requests with 401", async ({
        request,
    }) => {
        const pullRes = await request.get("/api/pro/sync");
        expect(pullRes.status()).toBe(401);

        const pushRes = await request.post("/api/pro/sync", {
            data: { invoices: [], deletedInvoices: [] },
        });
        expect(pushRes.status()).toBe(401);
    });

    test("Free plan gates Cloud Sync button to Pro modal without calling sync API", async ({
        page,
    }) => {
        let syncRequests = 0;
        await page.route("**/api/pro/sync*", async (route) => {
            syncRequests += 1;
            await route.fulfill({ status: 403, json: { ok: false } });
        });

        await page.goto("/en/invoices");
        const syncGateBtn = page.getByRole("button", {
            name: /Cloud Sync · Pro/i,
        });
        await expect(syncGateBtn).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);

        await syncGateBtn.click();
        await expect(page.getByRole("dialog")).toBeVisible();
        expect(syncRequests).toBe(0);
    });

    test("Pro user syncs local invoices with cloud phone invoices and tombstones deletions without overflow", async ({
        page,
    }) => {
        const cloudInvoices = new Map<string, Record<string, unknown>>([
            [REMOTE_PHONE_INVOICE.details.invoiceNumber, REMOTE_PHONE_INVOICE],
        ]);
        const cloudDeleted = new Map<string, number>();
        const pushPayloads: Array<{
            invoices: Array<{ details?: { invoiceNumber?: string } }>;
            deletedInvoices: Array<{ invoiceNumber: string; deletedAtMs: number }>;
        }> = [];

        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "user-cloud-sync-1",
                        email: "pro-sync@studio.in",
                        name: "Pro Sync User",
                        emailVerified: true,
                    },
                    session: { id: "sess-cloud-sync-1" },
                },
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "user-cloud-sync-1",
                        email: "pro-sync@studio.in",
                        name: "Pro Sync User",
                        emailVerified: true,
                    },
                    plan: "pro_yearly",
                    tier: "pro",
                    capabilities: {
                        remove_watermark: true,
                        payment_tracker: true,
                        ca_pack: true,
                        cloud_sync: true,
                        recurring_invoices: true,
                        auto_reminders: true,
                        multi_brand: false,
                        team_seats: false,
                        bulk_ca_pack: false,
                        priority_reminders: false,
                    },
                    licenseKeyMasked: "BM-PRO-••••-SYNC",
                    boundEmail: "pro-sync@studio.in",
                    source: "db",
                },
            });
        });

        await page.route("**/api/pro/sync*", async (route) => {
            if (route.request().method() === "GET") {
                await route.fulfill({
                    status: 200,
                    json: {
                        ok: true,
                        syncedAt: Date.now(),
                        invoices: Array.from(cloudInvoices.values()),
                        deletedInvoices: Array.from(cloudDeleted.entries()).map(
                            ([invoiceNumber, deletedAtMs]) => ({
                                invoiceNumber,
                                deletedAtMs,
                            })
                        ),
                        businessProfile: null,
                        businessProfileUpdatedAtMs: 0,
                        senders: [],
                        sendersUpdatedAtMs: 0,
                        receivers: [],
                        receiversUpdatedAtMs: 0,
                    },
                });
                return;
            }

            const body = route.request().postDataJSON() as {
                invoices?: Array<{
                    details?: { invoiceNumber?: string; savedAtMs?: number };
                }>;
                deletedInvoices?: Array<{
                    invoiceNumber: string;
                    deletedAtMs: number;
                }>;
            };
            const incomingInvoices = body.invoices ?? [];
            const incomingDeletes = body.deletedInvoices ?? [];
            pushPayloads.push({
                invoices: incomingInvoices,
                deletedInvoices: incomingDeletes,
            });

            for (const inv of incomingInvoices) {
                const num = inv.details?.invoiceNumber?.trim();
                if (!num) continue;
                const existing = cloudInvoices.get(num) as
                    | { details?: { savedAtMs?: number } }
                    | undefined;
                const incTs = Number(inv.details?.savedAtMs ?? 0);
                const exTs = Number(existing?.details?.savedAtMs ?? 0);
                const delTs = cloudDeleted.get(num);
                const canUpload =
                    delTs !== undefined
                        ? incTs > delTs
                        : !existing || incTs >= exTs;
                if (canUpload) {
                    cloudDeleted.delete(num);
                    cloudInvoices.set(num, inv as Record<string, unknown>);
                }
            }

            for (const del of incomingDeletes) {
                const existing = cloudInvoices.get(del.invoiceNumber) as
                    | { details?: { savedAtMs?: number } }
                    | undefined;
                const exTs = Number(existing?.details?.savedAtMs ?? 0);
                const prevDelTs = cloudDeleted.get(del.invoiceNumber);
                if (existing && del.deletedAtMs < exTs) continue;
                if (prevDelTs !== undefined && del.deletedAtMs <= prevDelTs) continue;
                cloudInvoices.delete(del.invoiceNumber);
                cloudDeleted.set(del.invoiceNumber, del.deletedAtMs);
            }

            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    syncedAt: Date.now(),
                    invoices: Array.from(cloudInvoices.values()),
                    deletedInvoices: Array.from(cloudDeleted.entries()).map(
                        ([invoiceNumber, deletedAtMs]) => ({
                            invoiceNumber,
                            deletedAtMs,
                        })
                    ),
                    businessProfile: null,
                    businessProfileUpdatedAtMs: 0,
                    senders: [],
                    sendersUpdatedAtMs: 0,
                    receivers: [],
                    receiversUpdatedAtMs: 0,
                    stats: {
                        uploaded: incomingInvoices.length,
                        updatedFromCloud: 1,
                        deleted: incomingDeletes.length,
                    },
                },
            });
        });

        // Create and save a local invoice on the laptop builder
        await page.goto("/en");
        await page
            .locator('input[name="receiver.name"]')
            .fill("Laptop Client Pvt Ltd");
        await page
            .locator('nav[aria-label="Invoice form steps"] ol li button')
            .nth(1)
            .click();
        await page
            .locator('input[name="details.invoiceNumber"]')
            .fill("INV-LAPTOP-101");
        await page
            .locator('nav[aria-label="Invoice form steps"] ol li button')
            .nth(2)
            .click();
        await page.getByPlaceholder("Item name").fill("Architecture Audit");
        await page.getByLabel("Quantity:").fill("1");
        await page.getByLabel("Rate:").fill("20000");

        await page.locator('header a[href$="/invoices"]:visible').first().click();
        await expect(
            page.getByRole("heading", { name: "Invoice Tracker" })
        ).toBeVisible();

        await page
            .getByRole("button", { name: /Save Current Draft/i })
            .first()
            .click();

        await expect(
            page.getByText("Laptop Client Pvt Ltd").filter({ visible: true }).first()
        ).toBeVisible();

        // Trigger explicit Cloud Sync
        const syncBtn = page.getByRole("button", {
            name: /Synced|Sync Now/i,
        });
        await expect(syncBtn).toBeVisible();
        await syncBtn.click();

        // Both the local laptop invoice AND remote phone invoice should be visible
        await expect(
            page
                .getByText("Mobile Sync Client LLP")
                .filter({ visible: true })
                .first()
        ).toBeVisible();
        await expect(
            page
                .getByText("Laptop Client Pvt Ltd")
                .filter({ visible: true })
                .first()
        ).toBeVisible();

        await expect
            .poll(() =>
                pushPayloads.some((p) =>
                    p.invoices.some(
                        (i) => i.details?.invoiceNumber === "INV-LAPTOP-101"
                    )
                )
            )
            .toBe(true);

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow).toBe(false);

        // Delete the synced phone invoice and verify tombstone propagates on sync
        const deleteButtons = page
            .getByRole("button", {
                name: /Delete invoice INV-PHONE-202/i,
            })
            .filter({ visible: true });
        await deleteButtons.first().click();
        await page
            .getByRole("alertdialog")
            .getByRole("button", { name: /Delete/i })
            .click();

        await expect(
            page.getByText("Mobile Sync Client LLP").filter({ visible: true })
        ).toHaveCount(0);

        await page.getByRole("button", { name: /Synced|Sync Now/i }).click();
        await expect
            .poll(() =>
                pushPayloads.some((p) =>
                    p.deletedInvoices.some(
                        (d) => d.invoiceNumber === "INV-PHONE-202"
                    )
                )
            )
            .toBe(true);

        // Reload to confirm deleted invoice stays removed from cloud and local tracker
        await page.reload();
        await expect(
            page
                .getByText("Laptop Client Pvt Ltd")
                .filter({ visible: true })
                .first()
        ).toBeVisible();
        await expect(
            page.getByText("Mobile Sync Client LLP").filter({ visible: true })
        ).toHaveCount(0);
    });

    test("Legacy invoice without savedAtMs uploads to empty cloud account on sync", async ({
        page,
    }) => {
        const cloudInvoices = new Map<string, Record<string, unknown>>();
        const pushPayloads: Array<{
            invoices: Array<{ details?: { invoiceNumber?: string; savedAtMs?: number } }>;
            businessProfile?: { sender?: { name?: string; gstin?: string } } | null;
            businessProfileUpdatedAtMs?: number;
            senders?: Array<{ name?: string; gstin?: string; stateCode?: string }>;
            sendersUpdatedAtMs?: number;
        }> = [];

        await page.addInitScript(() => {
            if (!window.localStorage.getItem("billmint:businessProfile")) {
                window.localStorage.setItem(
                    "billmint:businessProfile",
                    JSON.stringify({
                        sender: {
                            name: "Legacy Studio",
                            gstin: "29AABCL1234F1Z5",
                            stateCode: "29",
                        },
                    })
                );
            }
            if (!window.localStorage.getItem("billmint:senders")) {
                window.localStorage.setItem(
                    "billmint:senders",
                    JSON.stringify([
                        {
                            id: "legacy-sender-1",
                            name: "Legacy Studio",
                            address: "MG Road",
                            zipCode: "560001",
                            city: "Bengaluru",
                            country: "India",
                            email: "legacy@studio.in",
                            phone: "9900011223",
                            gstin: "29AABCL1234F1Z5",
                            stateCode: "29",
                        },
                    ])
                );
            }
            if (!window.localStorage.getItem("savedInvoices")) {
                window.localStorage.setItem(
                    "savedInvoices",
                    JSON.stringify([
                        {
                            sender: {
                                name: "Legacy Studio",
                                address: "MG Road",
                                zipCode: "560001",
                                city: "Bengaluru",
                                country: "India",
                                email: "legacy@studio.in",
                                phone: "9900011223",
                            },
                            receiver: {
                                name: "Legacy Retainer Client",
                                address: "Indiranagar",
                                zipCode: "560038",
                                city: "Bengaluru",
                                country: "India",
                                email: "client@legacy.in",
                                phone: "9800011223",
                            },
                            details: {
                                invoiceNumber: "INV-LEGACY-001",
                                invoiceDate: "2026-10-01",
                                dueDate: "2026-10-15",
                                currency: "INR",
                                language: "English",
                                items: [
                                    {
                                        name: "Legacy Retainer",
                                        quantity: 1,
                                        unitPrice: 15000,
                                        total: 15000,
                                    },
                                ],
                                subTotal: 15000,
                                totalAmount: 15000,
                                totalAmountInWords: "Fifteen Thousand",
                                paymentTerms: "Net 15",
                                paymentStatus: "unpaid",
                                paidAmount: 0,
                                paidAt: "",
                            },
                        },
                    ])
                );
            }
        });

        await page.route("**/api/auth/get-session*", async (route) => {
            await route.fulfill({
                json: {
                    user: {
                        id: "user-legacy-sync-1",
                        email: "legacy@studio.in",
                        name: "Legacy User",
                        emailVerified: true,
                    },
                    session: { id: "sess-legacy-sync-1" },
                },
            });
        });

        await page.route("**/api/pro/entitlement*", async (route) => {
            await route.fulfill({
                json: {
                    ok: true,
                    authenticated: true,
                    user: {
                        id: "user-legacy-sync-1",
                        email: "legacy@studio.in",
                        name: "Legacy User",
                        emailVerified: true,
                    },
                    plan: "pro_yearly",
                    tier: "pro",
                    capabilities: {
                        remove_watermark: true,
                        payment_tracker: true,
                        ca_pack: true,
                        cloud_sync: true,
                        recurring_invoices: true,
                        auto_reminders: true,
                        multi_brand: false,
                        team_seats: false,
                        bulk_ca_pack: false,
                        priority_reminders: false,
                    },
                    licenseKeyMasked: "BM-PRO-••••-LEGC",
                    boundEmail: "legacy@studio.in",
                    source: "db",
                },
            });
        });

        await page.route("**/api/pro/sync*", async (route) => {
            if (route.request().method() === "GET") {
                await route.fulfill({
                    status: 200,
                    json: {
                        ok: true,
                        syncedAt: Date.now(),
                        invoices: Array.from(cloudInvoices.values()),
                        deletedInvoices: [],
                        businessProfile: null,
                        businessProfileUpdatedAtMs: 0,
                        senders: [],
                        sendersUpdatedAtMs: 0,
                        receivers: [],
                        receiversUpdatedAtMs: 0,
                    },
                });
                return;
            }
            const body = route.request().postDataJSON() as {
                invoices?: Array<{
                    details?: { invoiceNumber?: string; savedAtMs?: number };
                }>;
                businessProfile?: { sender?: { name?: string; gstin?: string } } | null;
                businessProfileUpdatedAtMs?: number;
                senders?: Array<{ name?: string; gstin?: string; stateCode?: string }>;
                sendersUpdatedAtMs?: number;
            };
            const incomingInvoices = body.invoices ?? [];
            pushPayloads.push({
                invoices: incomingInvoices,
                businessProfile: body.businessProfile,
                businessProfileUpdatedAtMs: body.businessProfileUpdatedAtMs,
                senders: body.senders,
                sendersUpdatedAtMs: body.sendersUpdatedAtMs,
            });

            for (const inv of incomingInvoices) {
                const num = inv.details?.invoiceNumber?.trim();
                if (!num) continue;
                if (!cloudInvoices.has(num)) {
                    cloudInvoices.set(num, inv as Record<string, unknown>);
                }
            }

            await route.fulfill({
                status: 200,
                json: {
                    ok: true,
                    syncedAt: Date.now(),
                    invoices: Array.from(cloudInvoices.values()),
                    deletedInvoices: [],
                    businessProfile: null,
                    businessProfileUpdatedAtMs: 0,
                    senders: [],
                    sendersUpdatedAtMs: 0,
                    receivers: [],
                    receiversUpdatedAtMs: 0,
                    stats: {
                        uploaded: cloudInvoices.size,
                        updatedFromCloud: 0,
                        deleted: 0,
                    },
                },
            });
        });

        await page.goto("/en/invoices");
        await expect(
            page.getByText("Legacy Retainer Client").filter({ visible: true }).first()
        ).toBeVisible();

        await expect
            .poll(() =>
                pushPayloads.some(
                    (p) =>
                        p.invoices.some(
                            (i) =>
                                i.details?.invoiceNumber === "INV-LEGACY-001" &&
                                i.details?.savedAtMs === 0
                        ) &&
                        p.businessProfile?.sender?.gstin === "29AABCL1234F1Z5" &&
                        (p.businessProfileUpdatedAtMs ?? 0) >= 1 &&
                        p.senders?.some(
                            (s) =>
                                s.gstin === "29AABCL1234F1Z5" &&
                                s.stateCode === "29"
                        ) &&
                        (p.sendersUpdatedAtMs ?? 0) >= 1
                )
            )
            .toBe(true);
    });
});
