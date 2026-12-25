"use client";

import type { BillingCycle, CheckoutPlanId } from "@/lib/pricing";

const RAZORPAY_CHECKOUT_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";
const IDEMPOTENCY_STORAGE_PREFIX = "billmint:pay-idem:";
const memoryIdempotencyKeys = new Map<string, string>();

export type RazorpayHandlerResponse = {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
};

export type RazorpayFailureResponse = {
    error?: {
        code?: string;
        description?: string;
        source?: string;
        step?: string;
        reason?: string;
        metadata?: {
            order_id?: string;
            payment_id?: string;
        };
    };
};

export type RazorpayCheckoutOptions = {
    key: string;
    amount: number;
    currency: "INR";
    name: string;
    description: string;
    order_id: string;
    prefill?: {
        name?: string;
        email?: string;
        contact?: string;
    };
    notes?: Record<string, string>;
    theme?: {
        color?: string;
    };
    modal?: {
        ondismiss?: () => void;
        confirm_close?: boolean;
    };
    handler: (response: RazorpayHandlerResponse) => void;
};

type RazorpayInstance = {
    open: () => void;
    on: (event: "payment.failed", handler: (resp: RazorpayFailureResponse) => void) => void;
};

type RazorpayConstructor = new (options: RazorpayCheckoutOptions) => RazorpayInstance;

declare global {
    interface Window {
        Razorpay?: RazorpayConstructor;
    }
}

let scriptLoadPromise: Promise<RazorpayConstructor> | null = null;

export function loadRazorpayCheckout(): Promise<RazorpayConstructor> {
    if (typeof window === "undefined") {
        return Promise.reject(new Error("Razorpay Checkout requires a browser."));
    }
    if (window.Razorpay) {
        return Promise.resolve(window.Razorpay);
    }
    if (scriptLoadPromise) {
        return scriptLoadPromise;
    }

    scriptLoadPromise = new Promise<RazorpayConstructor>((resolve, reject) => {
        // Remove any stale script tag left over from a failed load so retry always fires onload/onerror.
        const existing = document.querySelector<HTMLScriptElement>(
            `script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`
        );
        if (existing) {
            existing.remove();
        }

        const script = document.createElement("script");
        script.src = RAZORPAY_CHECKOUT_SCRIPT_URL;
        script.async = true;
        script.crossOrigin = "anonymous";

        const cleanup = () => {
            script.removeEventListener("load", onLoad);
            script.removeEventListener("error", onError);
        };

        const onLoad = () => {
            cleanup();
            if (window.Razorpay) {
                resolve(window.Razorpay);
            } else {
                script.remove();
                scriptLoadPromise = null;
                reject(new Error("Razorpay Checkout failed to initialize."));
            }
        };

        const onError = () => {
            cleanup();
            script.remove();
            scriptLoadPromise = null;
            reject(
                new Error(
                    "Could not load Razorpay Checkout. Check your connection or ad-blocker."
                )
            );
        };

        script.addEventListener("load", onLoad);
        script.addEventListener("error", onError);
        document.body.appendChild(script);
    });

    return scriptLoadPromise;
}

function randomIdempotencyKey(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return `bm_ord_${crypto.randomUUID()}`;
    }
    return `bm_ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function storageKeyForAttempt(
    userId: string,
    plan: CheckoutPlanId,
    billingCycle: BillingCycle
): string {
    return `${IDEMPOTENCY_STORAGE_PREFIX}${userId}:${plan}:${billingCycle}`;
}

export function getOrCreateOrderIdempotencyKey(
    userId: string,
    plan: CheckoutPlanId,
    billingCycle: BillingCycle
): string {
    const key = storageKeyForAttempt(userId, plan, billingCycle);
    try {
        const existing = window.sessionStorage.getItem(key);
        if (existing && /^[A-Za-z0-9._:-]{8,128}$/.test(existing)) {
            memoryIdempotencyKeys.set(key, existing);
            return existing;
        }
        const created = memoryIdempotencyKeys.get(key) ?? randomIdempotencyKey();
        memoryIdempotencyKeys.set(key, created);
        window.sessionStorage.setItem(key, created);
        return created;
    } catch {
        const existingMem = memoryIdempotencyKeys.get(key);
        if (existingMem) return existingMem;
        const created = randomIdempotencyKey();
        memoryIdempotencyKeys.set(key, created);
        return created;
    }
}

export function rotateOrderIdempotencyKey(
    userId: string,
    plan: CheckoutPlanId,
    billingCycle: BillingCycle
): string {
    const key = storageKeyForAttempt(userId, plan, billingCycle);
    const created = randomIdempotencyKey();
    memoryIdempotencyKeys.set(key, created);
    try {
        window.sessionStorage.setItem(key, created);
    } catch {
        // memory fallback already updated
    }
    return created;
}

export function clearOrderIdempotencyKey(
    userId: string,
    plan: CheckoutPlanId,
    billingCycle: BillingCycle
): void {
    const key = storageKeyForAttempt(userId, plan, billingCycle);
    memoryIdempotencyKeys.delete(key);
    try {
        window.sessionStorage.removeItem(key);
    } catch {
        // ignore storage errors
    }
}
