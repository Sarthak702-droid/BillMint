import { isFieldEncryptionEnabled } from "@/lib/server/fieldEncryption";
import { getRazorpayConfig, getRazorpaySubscriptionPlanId } from "@/lib/server/razorpay";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { getTelegramConfig } from "@/lib/server/telegram";
import { isWhatsappCloudApiConfigured } from "@/lib/server/whatsapp";

export type ReadinessReport = {
    ok: boolean;
    readyForLaunch: boolean;
    checkedAt: string;
    checks: {
        supabase: {
            configured: boolean;
            reachable: boolean;
            schema0017Ready: boolean;
        };
        upstashRedis: {
            configured: boolean;
            reachable: boolean;
            mode: "redis" | "in_memory_fallback";
        };
        auth: {
            secretConfigured: boolean;
            urlConfigured: boolean;
            googleOAuthConfigured: boolean;
        };
        razorpay: {
            configured: boolean;
            webhookConfigured: boolean;
            mode: "live" | "test" | "unconfigured";
            plansConfigured: {
                proMonthly: boolean;
                proYearly: boolean;
                agencyMonthly: boolean;
                agencyYearly: boolean;
                totalConfigured: number;
            };
        };
        email: {
            configured: boolean;
            provider: "resend" | "smtp" | "none";
        };
        whatsapp: {
            mode: "cloud_api" | "wa_me_fallback";
            templateConfigured: boolean;
        };
        telegram: {
            configured: boolean;
            botUsernameConfigured: boolean;
            webhookSecretConfigured: boolean;
        };
        encryption: {
            fieldEncryptionEnabled: boolean;
        };
        cron: {
            secretConfigured: boolean;
        };
        compliance: {
            legalEntityConfigured: boolean;
            grievanceOfficerConfigured: boolean;
            grievanceEmailConfigured: boolean;
            businessAddressConfigured: boolean;
            securityAlertWebhookConfigured: boolean;
        };
    };
    blockers: string[];
};

const isPlaceholder = (value: string | undefined): boolean => {
    const trimmed = value?.trim() ?? "";
    if (!trimmed) return true;
    return /(REPLACE|YOUR_|CHANGEME|CHANGE_ME|example\.com|placeholder|<|>|\.\.\.|TODO)/i.test(
        trimmed
    );
};

async function pingUpstash(): Promise<{ configured: boolean; reachable: boolean }> {
    const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
    const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (!restUrl || !restToken || isPlaceholder(restUrl) || isPlaceholder(restToken)) {
        return { configured: false, reachable: false };
    }
    try {
        const res = await fetch(`${restUrl}/ping`, {
            method: "POST",
            headers: { Authorization: `Bearer ${restToken}` },
            signal: AbortSignal.timeout(2500),
            cache: "no-store",
        });
        return { configured: true, reachable: res.ok };
    } catch {
        return { configured: true, reachable: false };
    }
}

export async function buildReadinessReport(): Promise<ReadinessReport> {
    const blockers: string[] = [];

    // 1. Supabase live check + 0017 schema probe
    const supabase = getSupabaseAdmin();
    let supabaseReachable = false;
    let schema0017Ready = false;
    if (supabase) {
        try {
            const [pingRes, erasedRes] = await Promise.all([
                supabase.rpc("count_founding_lifetime_seats"),
                supabase
                    .from("erased_workspace_ids")
                    .select("workspace_owner_id", { head: true, count: "exact" })
                    .limit(0),
            ]);
            supabaseReachable = !pingRes.error;
            schema0017Ready = !pingRes.error && !erasedRes.error;
        } catch {
            supabaseReachable = false;
            schema0017Ready = false;
        }
    }
    if (!supabase) blockers.push("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured");
    else if (!supabaseReachable) blockers.push("Supabase database unreachable or RPC missing");
    else if (!schema0017Ready) blockers.push("Supabase migration 0017_audit_followups.sql incomplete");

    // 2. Upstash Redis check
    const upstash = await pingUpstash();
    if (!upstash.configured) {
        blockers.push("Upstash Redis not configured (rate limits fall back to in-memory)");
    } else if (!upstash.reachable) {
        blockers.push("Upstash Redis configured but unreachable");
    }

    // 3. Auth check
    const authSecretOk = !isPlaceholder(process.env.BETTER_AUTH_SECRET);
    const authUrlOk = !isPlaceholder(process.env.BETTER_AUTH_URL);
    const googleOAuthOk =
        !isPlaceholder(process.env.GOOGLE_CLIENT_ID) &&
        !isPlaceholder(process.env.GOOGLE_CLIENT_SECRET);
    if (!authSecretOk) blockers.push("BETTER_AUTH_SECRET missing");
    if (!authUrlOk) blockers.push("BETTER_AUTH_URL missing or placeholder");
    if (!googleOAuthOk) blockers.push("Google OAuth credentials missing");

    // 4. Razorpay check
    const rzp = getRazorpayConfig();
    const plansConfigured = {
        proMonthly: Boolean(getRazorpaySubscriptionPlanId("pro_monthly", "monthly")),
        proYearly: Boolean(getRazorpaySubscriptionPlanId("pro_yearly", "yearly")),
        agencyMonthly: Boolean(getRazorpaySubscriptionPlanId("agency", "monthly")),
        agencyYearly: Boolean(getRazorpaySubscriptionPlanId("agency", "yearly")),
    };
    const totalPlans = [
        plansConfigured.proMonthly,
        plansConfigured.proYearly,
        plansConfigured.agencyMonthly,
        plansConfigured.agencyYearly,
    ].filter(Boolean).length;
    if (!rzp.isConfigured) blockers.push("Razorpay API keys missing");
    if (!rzp.isWebhookConfigured) blockers.push("RAZORPAY_WEBHOOK_SECRET missing");
    if (totalPlans < 4) {
        blockers.push(`Only ${totalPlans}/4 Razorpay recurring plan IDs configured`);
    }

    // 5. Email check
    const resendFromRaw = process.env.RESEND_FROM_EMAIL?.trim() || "";
    const resendFromValid =
        Boolean(resendFromRaw) &&
        !/(REPLACE|YOUR_|CHANGEME|CHANGE_ME|example\.com|placeholder|\.\.\.|TODO)/i.test(resendFromRaw) &&
        /^([^<>]+<[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+>|[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+)$/.test(resendFromRaw);
    const resendOk =
        !isPlaceholder(process.env.RESEND_API_KEY) && resendFromValid;
    const smtpOk =
        !isPlaceholder(process.env.NODEMAILER_EMAIL) &&
        !isPlaceholder(process.env.NODEMAILER_PW);
    const emailProvider: "resend" | "smtp" | "none" = resendOk
        ? "resend"
        : smtpOk
          ? "smtp"
          : "none";
    if (emailProvider === "none") {
        blockers.push("Email provider not configured (set RESEND_* or NODEMAILER_*)");
    }

    // 6. WhatsApp Cloud API (optional — falls back to wa.me links)
    const waCloud = isWhatsappCloudApiConfigured();
    const waTemplate = !isPlaceholder(process.env.WHATSAPP_REMINDER_TEMPLATE_NAME);
    const telegramCfg = getTelegramConfig();

    // 7. Field encryption
    const fieldEncryptionEnabled = isFieldEncryptionEnabled();
    if (!fieldEncryptionEnabled) {
        blockers.push("BILLMINT_DATA_ENCRYPTION_KEY missing or invalid");
    }

    // 8. Cron secret
    const cronSecretConfigured = !isPlaceholder(process.env.CRON_SECRET);
    if (!cronSecretConfigured) blockers.push("CRON_SECRET missing");

    // 9. DPDP & Razorpay compliance metadata
    const legalEntityConfigured = !isPlaceholder(process.env.NEXT_PUBLIC_LEGAL_ENTITY_NAME);
    const grievanceOfficerConfigured = !isPlaceholder(
        process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME
    );
    const grievanceEmailConfigured = !isPlaceholder(process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL);
    const businessAddressConfigured = !isPlaceholder(process.env.NEXT_PUBLIC_BUSINESS_ADDRESS);
    const securityAlertWebhookConfigured = !isPlaceholder(
        process.env.SECURITY_ALERT_WEBHOOK_URL
    );

    if (!grievanceOfficerConfigured) {
        blockers.push("NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME missing or placeholder");
    }
    if (!businessAddressConfigured) {
        blockers.push("NEXT_PUBLIC_BUSINESS_ADDRESS missing or placeholder");
    }
    if (!securityAlertWebhookConfigured) {
        blockers.push("SECURITY_ALERT_WEBHOOK_URL missing or placeholder");
    }

    const coreOk = Boolean(supabase && supabaseReachable && authSecretOk && googleOAuthOk);

    return {
        ok: coreOk,
        readyForLaunch: blockers.length === 0 && rzp.mode === "live",
        checkedAt: new Date().toISOString(),
        checks: {
            supabase: {
                configured: Boolean(supabase),
                reachable: supabaseReachable,
                schema0017Ready,
            },
            upstashRedis: {
                configured: upstash.configured,
                reachable: upstash.reachable,
                mode: upstash.configured && upstash.reachable ? "redis" : "in_memory_fallback",
            },
            auth: {
                secretConfigured: authSecretOk,
                urlConfigured: authUrlOk,
                googleOAuthConfigured: googleOAuthOk,
            },
            razorpay: {
                configured: rzp.isConfigured,
                webhookConfigured: rzp.isWebhookConfigured,
                mode: rzp.isConfigured ? rzp.mode : "unconfigured",
                plansConfigured: {
                    ...plansConfigured,
                    totalConfigured: totalPlans,
                },
            },
            email: {
                configured: emailProvider !== "none",
                provider: emailProvider,
            },
            whatsapp: {
                mode: waCloud ? "cloud_api" : "wa_me_fallback",
                templateConfigured: waTemplate,
            },
            telegram: {
                configured: telegramCfg.enabled,
                botUsernameConfigured: Boolean(telegramCfg.botUsername),
                webhookSecretConfigured: telegramCfg.webhookSecretConfigured,
            },
            encryption: {
                fieldEncryptionEnabled,
            },
            cron: {
                secretConfigured: cronSecretConfigured,
            },
            compliance: {
                legalEntityConfigured,
                grievanceOfficerConfigured,
                grievanceEmailConfigured,
                businessAddressConfigured,
                securityAlertWebhookConfigured,
            },
        },
        blockers,
    };
}
