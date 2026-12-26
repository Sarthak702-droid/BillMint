import crypto from "node:crypto";

/**
 * Server-side application-layer AES-256-GCM field encryption & PII masking helpers
 * for DPDP Rules, 2025 Rule 6 (Reasonable Security Safeguards).
 *
 * Activated when `BILLMINT_DATA_ENCRYPTION_KEY` is configured (32-byte base64 or 64-char hex).
 * Values are prefixed with `enc:v1:<iv_b64>:<tag_b64>:<ct_b64>` so legacy plaintext rows
 * remain transparently readable and seamlessly upgrade on the next write.
 */

const ENC_PREFIX = "enc:v1:";
const IV_LENGTH = 12;

function parseEncryptionKey(): Buffer | null {
    const raw = process.env.BILLMINT_DATA_ENCRYPTION_KEY?.trim();
    if (!raw) return null;

    // 64-char hex -> 32 bytes
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
        return Buffer.from(raw, "hex");
    }

    // base64 -> check decoded length is 32 bytes
    try {
        const buf = Buffer.from(raw, "base64");
        if (buf.length === 32) return buf;
    } catch {
        // Fall through
    }

    // Derive warning only once per call if misconfigured
    console.warn(
        "[billmint:crypto] BILLMINT_DATA_ENCRYPTION_KEY must be 32 bytes (base64 or 64-char hex). Ignoring invalid key."
    );
    return null;
}

export function isFieldEncryptionEnabled(): boolean {
    return parseEncryptionKey() !== null;
}

export function isEncryptedField(value: unknown): value is string {
    return typeof value === "string" && value.startsWith(ENC_PREFIX);
}

/**
 * Encrypts a non-empty string with AES-256-GCM when BILLMINT_DATA_ENCRYPTION_KEY is set.
 * Returns plaintext unchanged if the key is not configured or the value is already encrypted.
 */
export function encryptField(plaintext: string): string {
    if (!plaintext || isEncryptedField(plaintext)) return plaintext;
    const key = parseEncryptionKey();
    if (!key) return plaintext;

    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([
        cipher.update(plaintext, "utf8"),
        cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    return `${ENC_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts a value encrypted with `encryptField`.
 * Legacy plaintext strings pass through unchanged.
 */
export function decryptField(value: string): string {
    if (!isEncryptedField(value)) return value;
    const key = parseEncryptionKey();
    if (!key) {
        // Fail safely without leaking ciphertext structure as bogus UI data
        console.warn(
            "[billmint:crypto] Encrypted field encountered but BILLMINT_DATA_ENCRYPTION_KEY is unset."
        );
        return "";
    }

    const parts = value.slice(ENC_PREFIX.length).split(":");
    if (parts.length !== 3) return "";

    try {
        const iv = Buffer.from(parts[0], "base64");
        const tag = Buffer.from(parts[1], "base64");
        const ciphertext = Buffer.from(parts[2], "base64");
        const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([
            decipher.update(ciphertext),
            decipher.final(),
        ]);
        return decrypted.toString("utf8");
    } catch {
        console.error("[billmint:crypto] Failed to decrypt AES-256-GCM field.");
        return "";
    }
}

/**
 * Encrypts specified string keys in a shallow object (returns a shallow clone).
 */
export function encryptObjectFields<T extends Record<string, unknown>>(
    obj: T,
    keys: readonly string[]
): T {
    if (!obj || typeof obj !== "object" || !isFieldEncryptionEnabled()) {
        return obj;
    }
    const out: Record<string, unknown> = { ...obj };
    for (const k of keys) {
        const val = out[k];
        if (typeof val === "string" && val.trim().length > 0) {
            out[k] = encryptField(val);
        }
    }
    return out as T;
}

/**
 * Decrypts specified string keys in a shallow object (returns a shallow clone).
 */
export function decryptObjectFields<T extends Record<string, unknown>>(
    obj: T,
    keys: readonly string[]
): T {
    if (!obj || typeof obj !== "object") return obj;
    const out: Record<string, unknown> = { ...obj };
    for (const k of keys) {
        const val = out[k];
        if (typeof val === "string" && isEncryptedField(val)) {
            out[k] = decryptField(val);
        }
    }
    return out as T;
}

/**
 * Deterministic salted SHA-256 hash for correlating email/IP in logs
 * without storing raw personal identifiers.
 */
export function hashEmailForLog(email: string): string {
    const salt =
        process.env.BETTER_AUTH_SECRET?.trim() || "billmint-dpdp-email-salt";
    return crypto
        .createHash("sha256")
        .update(`${salt}:email:${email.trim().toLowerCase()}`, "utf8")
        .digest("hex")
        .slice(0, 24);
}

export function hashIpForLog(ip: string): string {
    const salt =
        process.env.BETTER_AUTH_SECRET?.trim() || "billmint-dpdp-ip-salt";
    return crypto
        .createHash("sha256")
        .update(`${salt}:ip:${ip.trim()}`, "utf8")
        .digest("hex")
        .slice(0, 20);
}

// ---------------------------------------------------------------------------
// Masking helpers for logs, admin UI, and non-privileged views
// ---------------------------------------------------------------------------
export function maskEmail(email: string | null | undefined): string {
    if (!email || typeof email !== "string") return "";
    const trimmed = email.trim();
    const at = trimmed.indexOf("@");
    if (at <= 0) return "***";
    const local = trimmed.slice(0, at);
    const domain = trimmed.slice(at + 1);
    return `${local.slice(0, 1)}***@${domain}`;
}

export function maskPhone(phone: string | null | undefined): string {
    if (!phone || typeof phone !== "string") return "";
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 4) return "****";
    return `${"*".repeat(Math.max(2, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskBankAccount(accountNumber: string | null | undefined): string {
    if (!accountNumber || typeof accountNumber !== "string") return "";
    const trimmed = accountNumber.trim();
    if (trimmed.length <= 4) return "****";
    return `${"*".repeat(Math.min(12, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

export function maskUpiId(upiId: string | null | undefined): string {
    if (!upiId || typeof upiId !== "string") return "";
    const at = upiId.indexOf("@");
    if (at <= 0) return "***";
    const handle = upiId.slice(0, at);
    const psp = upiId.slice(at + 1);
    return `${handle.slice(0, 2)}***@${psp}`;
}
