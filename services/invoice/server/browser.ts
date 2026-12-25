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
 * The launch is memoised as a promise so concurrent requests arriving during
 * a cold start share one launch rather than each starting their own.
 */
let browserPromise: Promise<Browser> | null = null;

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

    // Everywhere else — local dev, `next start`, a self-hosted server, CI —
    // prefer `puppeteer`'s bundled Chromium, or fall back to Playwright/system
    // Chromium if postinstall scripts were skipped.
    const puppeteer = (await import("puppeteer")).default;

    const findFallbackExecutable = (): string | undefined => {
        const envPath = process.env.PUPPETEER_EXECUTABLE_PATH?.trim();
        if (envPath && fs.existsSync(envPath)) return envPath;

        try {
            const defaultPath = puppeteer.executablePath();
            if (defaultPath && fs.existsSync(defaultPath)) return defaultPath;
        } catch {
            // Fall through to Playwright / system browser discovery.
        }

        const pwCache = path.join(os.homedir(), ".cache", "ms-playwright");
        if (fs.existsSync(pwCache)) {
            const dirs = fs
                .readdirSync(pwCache)
                .filter((d) => d.startsWith("chromium-"))
                .sort()
                .reverse();
            for (const dir of dirs) {
                const candidate = path.join(
                    pwCache,
                    dir,
                    "chrome-linux64",
                    "chrome"
                );
                if (fs.existsSync(candidate)) return candidate;
            }
        }

        for (const sysPath of [
            "/usr/bin/google-chrome",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
        ]) {
            if (fs.existsSync(sysPath)) return sysPath;
        }
        return undefined;
    };

    const executablePath = findFallbackExecutable();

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

    return puppeteer.launch({
        ...(executablePath ? { executablePath } : {}),
        ...(launchEnv ? { env: launchEnv } : {}),
        args: ["--no-sandbox", "--disable-setuid-sandbox"],
        headless: true,
    }) as unknown as Promise<Browser>;
}

function isAlive(browser: Browser): boolean {
    // `connected` is the modern property; fall back for older typings.
    if (typeof browser.connected === "boolean") return browser.connected;
    if (typeof browser.isConnected === "function") return browser.isConnected();
    return false;
}

/**
 * Returns the shared browser, launching or relaunching it as needed.
 *
 * A browser that has crashed or been killed externally is discarded and
 * replaced rather than handed out in a dead state.
 */
export async function getBrowser(): Promise<Browser> {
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

/** Closes the shared browser. Used on shutdown and by tests. */
export async function closeBrowser(): Promise<void> {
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
