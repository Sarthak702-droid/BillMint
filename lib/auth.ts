import { betterAuth } from "better-auth";
import { dash } from "@better-auth/infra";

const rawBaseUrl =
    process.env.BETTER_AUTH_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    "https://billmint-nine.vercel.app";

const baseURL = rawBaseUrl.replace(/\/+$/, "");

const hasGoogleCredentials = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
);

export const auth = betterAuth({
    baseURL,
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins: [
        "https://billmint-nine.vercel.app",
        "https://billmint-sarthak-tripathys-projects.vercel.app",
        "https://billmint-git-master-sarthak-tripathys-projects.vercel.app",
        "http://localhost:3000",
        baseURL,
    ],
    // Stateless JWE cookie sessions — works without a separate SQL database.
    session: {
        cookieCache: {
            enabled: true,
            maxAge: 7 * 24 * 60 * 60,
            strategy: "jwe",
            refreshCache: true,
        },
    },
    emailAndPassword: {
        enabled: false,
    },
    socialProviders: hasGoogleCredentials
        ? {
              google: {
                  prompt: "select_account",
                  clientId: process.env.GOOGLE_CLIENT_ID as string,
                  clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
              },
          }
        : {},
    plugins: [
        dash({
            apiKey: process.env.BETTER_AUTH_API_KEY,
        }),
    ],
});
