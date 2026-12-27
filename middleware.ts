import createMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";

export default createMiddleware(routing);

export const config = {
    // Skip paths that should not be internationalized: API, Next internals,
    // Vercel internals, public live invoice links (/i/[slug]), and asset files.
    matcher: ["/((?!api|_next|_vercel|i/|.*\\..*).*)"],
};
