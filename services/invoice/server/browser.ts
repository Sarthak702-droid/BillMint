import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser } from "puppeteer-core";


/**
 * Shared headless-Chromium instance.
 *
 * PDF generation used to launch a browser and tear it down again on every
 * request, which dominated the request time (seconds, not milliseconds).
 * Chromium is expensive to start but cheap to open a page in, so the browser
 * is kept alive across requests and only pages are created and closed.
 *
 * In `LOW_MEMORY_MODE=true` (e.g. 512 MB free-tier containers like Render/Railway),
 * Chromium launches with constrained memory flags and automatically closes
 * after an idle window so Node.js stays safely below the OOM ceiling.
 *
 * The launch is memoised as a promise so concurrent requests arriving during
 * a cold start share one launch rather than each starting their own.
 */
let browserPromise: Promise<Browser> | null = null;
let idleCloseTimer: ReturnType<typeof setTimeout> | null = null;

/** Enabled on constrained 512 MB containers (Render Free, Railway Free). */
export function isLowMemoryMode(): boolean {
    const raw = process.env.LOW_MEMORY_MODE?.trim().toLowerCase();
    return raw === "true" || raw === "1" || raw === "yes";
}

export function cancelBrowserIdleClose(): void {
    if (idleCloseTimer) {
        clearTimeout(idleCloseTimer);
        idleCloseTimer = null;
    }
}

/** Schedules browser shutdown after `delayMs` of inactivity (used in low-memory mode). */
export function scheduleBrowserIdleClose(
    delayMs = 25_000,
    onBeforeClose?: () => void
): void {
    if (!isLowMemoryMode()) return;
    cancelBrowserIdleClose();
    idleCloseTimer = setTimeout(() => {
        idleCloseTimer = null;
        onBeforeClose?.();
        void closeBrowser();
    }, delayMs);
    // Never keep the Node event loop alive just for cleanup.
    if (typeof idleCloseTimer.unref === "function") {
        idleCloseTimer.unref();
    }
}

const LOW_MEMORY_CHROMIUM_ARGS = [
    "--no-zygote",
    "--renderer-process-limit=1",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-default-apps",
    "--disable-sync",
    "--mute-audio",
    "--js-flags=--max-old-space-size=128",
];

/**
 * True only on a serverless platform, where the bundled Chromium binary from
 * @sparticuz/chromium is the right (and only) option.
 *
 * This used to test `ENV === "production"`, which is true for *any* production
 * build — including `next start` on a normal machine, where that Lambda-targeted
 * binary cannot run at all. That made the production bundle untestable locally,
 * and would equally have broken a self-hosted deployment.
 */
function isServerless(): boolean {
    return Boolean(
        process.env.AWS_LAMBDA_FUNCTION_NAME ||
            process.env.VERCEL ||
            process.env.NETLIFY
    );
}

async function launchBrowser(): Promise<Browser> {
    if (isServerless()) {
        const chromium = (await import("@sparticuz/chromium")).default;
        const puppeteer = (await import("puppeteer-core")).default;

        return puppeteer.launch({
            // `--ignore-certificate-errors` was removed: it disabled TLS
            // verification for everything the browser fetched.
            args: [...chromium.args, "--disable-dev-shm-usage"],
            executablePath: await chromium.executablePath(),
            headless: true,
        });
    }

    // Everywhere else — Docker VPS, local dev, `next start`, CI —
    // prefer `puppeteer-core` with PUPPETEER_EXECUTABLE_PATH or system Chromium
    // (so production Docker images can prune the bulky `puppeteer` devDependency).
    const findSystemExecutable = (): string | undefined => {
        const envPath = process.env.PUPPETEER_EXECUTABLE_PATH?.trim();
        if (envPath && fs.existsSync(envPath)) return envPath;

        const pwCache = path.join(os.homedir(), ".cache", "ms-playwright");
        if (fs.existsSync(pwCache)) {
            const dirs = fs
                .readdirSync(pwCache)
                .filter((d) => d.startsWith("chromium-"))
                .sort()
                .reverse();
            for (const dir of dirs) {
                for (const sub of ["chrome-linux64", "chrome-linux", "chrome-mac"]) {
                    const candidate = path.join(pwCache, dir, sub, "chrome");
                    if (fs.existsSync(candidate)) return candidate;
                }
            }
        }

        for (const sysPath of [
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/google-chrome",
        ]) {
            if (fs.existsSync(sysPath)) return sysPath;
        }
        return undefined;
    };

    const sysExecutable = findSystemExecutable();

    // Chromium places SingletonSocket inside XDG_RUNTIME_DIR / TMPDIR. If a
    // runner provides a long temp path (> 40 chars), Unix domain sockets fail
    // with "Socket path too long" (108-byte sun_path limit).
    const longTempDir =
        (process.env.TMPDIR && process.env.TMPDIR.length > 40) ||
        (process.env.XDG_RUNTIME_DIR &&
            process.env.XDG_RUNTIME_DIR.length > 40);
    const launchEnv =
        process.platform !== "win32" && longTempDir && fs.existsSync("/tmp")
            ? { ...process.env, TMPDIR: "/tmp", XDG_RUNTIME_DIR: "/tmp" }
            : undefined;

    const extraMemoryArgs = isLowMemoryMode() ? LOW_MEMORY_CHROMIUM_ARGS : [];

    if (sysExecutable) {
        const puppeteerCore = (await import("puppeteer-core")).default;
        return puppeteerCore.launch({
            executablePath: sysExecutable,
            ...(launchEnv ? { env: launchEnv } : {}),
            args: [
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-gpu",
                ...extraMemoryArgs,
            ],
            headless: true,
        });
    }

    // Fallback for local dev machines where only full `puppeteer`'s bundled binary exists.
    const puppeteer = (await import("puppeteer")).default;
    const bundledPath = (() => {
        try {
            const p = puppeteer.executablePath();
            return p && fs.existsSync(p) ? p : undefined;
        } catch {
            return undefined;
        }
    })();

    return puppeteer.launch({
        ...(bundledPath ? { executablePath: bundledPath } : {}),
        ...(launchEnv ? { env: launchEnv } : {}),
        args: [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
            ...extraMemoryArgs,
        ],
        headless: true,
    }) as unknown as Promise<Browser>;
}

function isAlive(browser: Browser): boolean {
    return Boolean(browser.connected);
}

/**
 * Returns the shared browser, launching or relaunching it as needed.
 *
 * A browser that has crashed or been killed externally is discarded and
 * replaced rather than handed out in a dead state.
 */
export async function getBrowser(): Promise<Browser> {
    cancelBrowserIdleClose();

    if (browserPromise) {
        try {
            const existing = await browserPromise;
            if (isAlive(existing)) {
                return existing;
            }
        } catch {
            // Previous launch failed — fall through and retry below.
        }
        browserPromise = null;
    }

    browserPromise = launchBrowser().catch((error) => {
        // Don't cache a rejected promise, or every later request inherits it.
        browserPromise = null;
        throw error;
    });

    const browser = await browserPromise;

    browser.once("disconnected", () => {
        browserPromise = null;
    });

    return browser;
}

/** Closes the shared browser. Used on shutdown, idle-eviction, and by tests. */
export async function closeBrowser(): Promise<void> {
    cancelBrowserIdleClose();
    if (!browserPromise) return;

    const pending = browserPromise;
    browserPromise = null;

    try {
        const browser = await pending;
        await browser.close();
    } catch {
        // Already gone.
    }
}
