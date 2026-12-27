import type { Browser, Page } from "puppeteer-core";
import {
    cancelBrowserIdleClose,
    getBrowser,
    isLowMemoryMode,
    scheduleBrowserIdleClose,
} from "./browser";

/**
 * Keeps a single warm Puppeteer Page across requests so each PDF generation
 * avoids paying browser.newPage() startup overhead (~100-300ms).
 *
 * The page resets cleanly via setContent() on the next call, and because PDFs
 * always render a fresh <!DOCTYPE html> document with inline styles, no DOM
 * state leaks between requests.
 */
let pagePromise: Promise<Page> | null = null;

/** Tail of the queue. Each caller awaits the previous one before starting. */
let lock: Promise<unknown> = Promise.resolve();
let activeLeases = 0;

/** A4 at 96dpi, so `sm:` and `lg:` utilities resolve the way the preview does. */
export const PDF_VIEWPORT = { width: 794, height: 1123, deviceScaleFactor: 1 };

async function createPage(browser: Browser, signal: AbortSignal): Promise<Page> {
    const page = await browser.newPage();
    if (signal.aborted) {
        void page.close().catch(() => undefined);
        throw signal.reason ?? new Error("PDF page acquisition aborted.");
    }

    const onAbort = () => {
        void page.close().catch(() => undefined);
    };
    signal.addEventListener("abort", onAbort, { once: true });

    try {
        // Defense-in-depth SSRF barrier: inline CSS + data: URLs never require network access.
        await page.setRequestInterception(true);
        page.on("request", (req) => {
            const url = req.url();
            if (url === "about:blank" || url.startsWith("data:")) {
                void req.continue();
            } else {
                void req.abort("blockedbyclient");
            }
        });
        await page.setViewport(PDF_VIEWPORT);
        await page.emulateMediaType("print");
        if (signal.aborted) {
            void page.close().catch(() => undefined);
            throw signal.reason ?? new Error("PDF page acquisition aborted.");
        }
        return page;
    } catch (error) {
        void page.close().catch(() => undefined);
        throw error;
    } finally {
        signal.removeEventListener("abort", onAbort);
    }
}

async function acquirePage(signal: AbortSignal): Promise<Page> {
    if (pagePromise) {
        try {
            const existing = await pagePromise;
            if (!existing.isClosed()) return existing;
        } catch {
            // Fall through and make a new one.
        }
        pagePromise = null;
    }

    const browser: Browser = await getBrowser();
    if (signal.aborted) {
        throw signal.reason ?? new Error("PDF page acquisition aborted.");
    }

    const created = await createPage(browser, signal);
    // Only publish to shared `pagePromise` after setup succeeds and wasn't aborted,
    // so an expired attempt never leaks or closes a later caller's page.
    pagePromise = Promise.resolve(created);
    return created;
}

export type WithPdfPageOptions = {
    /** Optional epoch ms deadline covering queue wait, page acquisition, and execution. */
    deadlineMs?: number;
    /** Factory for the error thrown when `deadlineMs` expires. */
    createTimeoutError?: () => Error;
};

/**
 * Runs `fn` against the shared page, one caller at a time.
 *
 * Enforces `deadlineMs` across queue wait, page acquisition, and `fn` execution.
 * Timing out while queued rejects immediately without interrupting the active holder;
 * timing out while holding or acquiring the page isolates cleanup and frees `lock`.
 */
export async function withPdfPage<T>(
    fn: (page: Page, signal: AbortSignal) => Promise<T>,
    options?: WithPdfPageOptions
): Promise<T> {
    const buildTimeoutError = () =>
        options?.createTimeoutError?.() ?? new Error("PDF page operation timed out.");

    const deadlineMs = options?.deadlineMs;
    if (deadlineMs !== undefined && Date.now() >= deadlineMs) {
        return Promise.reject(buildTimeoutError());
    }

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settledCaller = false;
    let acquiredTurn = false;
    let activePage: Page | null = null;
    let abortReject: ((err: unknown) => void) | null = null;
    const abortPromise = new Promise<never>((_, reject) => {
        abortReject = reject;
    });
    // Prevent unhandled rejection when caller succeeds before any abort.
    abortPromise.catch(() => undefined);

    return new Promise<T>((resolveCaller, rejectCaller) => {
        const failCaller = (error: unknown) => {
            if (settledCaller) return;
            settledCaller = true;
            rejectCaller(error);
        };

        const succeedCaller = (value: T) => {
            if (settledCaller) return;
            settledCaller = true;
            resolveCaller(value);
        };

        if (deadlineMs !== undefined) {
            const remainingMs = deadlineMs - Date.now();
            if (remainingMs <= 0) {
                const timeoutError = buildTimeoutError();
                controller.abort(timeoutError);
                abortReject?.(timeoutError);
                failCaller(timeoutError);
                return;
            }

            timer = setTimeout(() => {
                const timeoutError = buildTimeoutError();
                controller.abort(timeoutError);
                if (acquiredTurn) {
                    pagePromise = null;
                    if (activePage) {
                        // Closing the active page unblocks hung setContent()/pdf() calls.
                        void activePage.close().catch(() => undefined);
                    }
                }
                abortReject?.(timeoutError);
                failCaller(timeoutError);
            }, remainingMs);
        }

        const run = lock.then(async () => {
            // If the deadline expired while queued behind another request, skip
            // opening or running `fn` and never disturb the previous caller's page.
            if (
                controller.signal.aborted ||
                (deadlineMs !== undefined && Date.now() >= deadlineMs)
            ) {
                if (timer !== undefined) clearTimeout(timer);
                if (!settledCaller) {
                    const timeoutError = buildTimeoutError();
                    controller.abort(timeoutError);
                    failCaller(timeoutError);
                }
                return;
            }

            acquiredTurn = true;
            activeLeases += 1;
            cancelBrowserIdleClose();
            let fnPromise: Promise<T> | undefined;

            try {
                const page = await Promise.race([
                    acquirePage(controller.signal),
                    abortPromise,
                ]);
                activePage = page;

                if (controller.signal.aborted) {
                    pagePromise = null;
                    void page.close().catch(() => undefined);
                    failCaller(controller.signal.reason ?? buildTimeoutError());
                    return;
                }

                // Invoke `fn` inside try via Promise.resolve().then(...) so even a
                // synchronous throw converts cleanly into an async rejection.
                fnPromise = Promise.resolve().then(() =>
                    fn(page, controller.signal)
                );
                const result = await Promise.race([fnPromise, abortPromise]);

                if (controller.signal.aborted) {
                    pagePromise = null;
                    void page.close().catch(() => undefined);
                    failCaller(controller.signal.reason ?? buildTimeoutError());
                    return;
                }

                if (timer !== undefined) clearTimeout(timer);
                succeedCaller(result);
            } catch (error) {
                pagePromise = null;
                if (activePage) {
                    await Promise.race([
                        activePage.close().catch(() => undefined),
                        new Promise<void>((r) => setTimeout(r, 1000)),
                    ]);
                }
                if (fnPromise) {
                    await Promise.race([
                        fnPromise.catch(() => undefined),
                        new Promise<void>((r) => setTimeout(r, 1000)),
                    ]);
                }
                failCaller(
                    controller.signal.aborted
                        ? controller.signal.reason ?? buildTimeoutError()
                        : error
                );
            } finally {
                if (timer !== undefined) clearTimeout(timer);
                if (controller.signal.aborted && activePage && !activePage.isClosed()) {
                    pagePromise = null;
                    void activePage.close().catch(() => undefined);
                }
                activeLeases = Math.max(0, activeLeases - 1);
                if (activeLeases === 0 && isLowMemoryMode()) {
                    scheduleBrowserIdleClose(25_000, () => {
                        pagePromise = null;
                    });
                }
            }
        });

        // Keep the chain alive even when this call rejects, or one failure would
        // poison every request behind it.
        lock = run.catch(() => undefined);
    });
}
