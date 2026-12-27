import crypto from "node:crypto";

/**
 * Server-side application-layer AES-256-GCM field encryption, HKDF-derived
 * HMAC log hashing, and PII masking helpers for DPDP Rules, 2025 Rule 6
 * (Reasonable Security Safeguards).
 *
 * Activated when `BILLMINT_DATA_ENCRYPTION_KEY` is configured (32-byte base64 or 64-char hex).
 * Values are prefixed with `enc:v1:<iv_b64>:<tag_b64>:<ct_b64>` so legacy plaintext rows
 * remain transparently readable and seamlessly upgrade on the next write.
 * Supports zero-downtime key rotation via `BILLMINT_DATA_ENCRYPTION_KEY_PREV` (decrypt-only).
 */

const ENC_PREFIX = "enc:v1:";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

// Ephemeral per-process fallback used ONLY in non-production when no secret env is set.
const DEV_EPHEMERAL_HMAC_SECRET = crypto.randomBytes(32);

export class FieldDecryptionError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "FieldDecryptionError";
    }
}

export class FieldEncryptionConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "FieldEncryptionConfigError";
    }
}

function isStrictProduction(): boolean {
    return (
        process.env.NODE_ENV === "production" &&
        process.env.BILLMINT_ALLOW_PLAINTEXT_DEV !== "1"
    );
}

function decodeKeyMaterial(raw: string | undefined): Buffer | null {
    const trimmed = raw?.trim();
    if (!trimmed) return null;

    // 64-char hex -> 32 bytes
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
        return Buffer.from(trimmed, "hex");
    }

    // base64 -> check decoded length is 32 bytes (and actually valid base64)
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
        console.warn(
            "[billmint:crypto] Encryption key must be 32 bytes (base64 or 64-char hex). Ignoring invalid key."
        );
        return null;
    }
    const buf = Buffer.from(trimmed, "base64");
    if (buf.length === 32) return buf;

    console.warn(
        "[billmint:crypto] Encryption key must decode to exactly 32 bytes. Ignoring invalid key."
    );
    return null;
}

function parseEncryptionKey(): Buffer | null {
    return decodeKeyMaterial(process.env.BILLMINT_DATA_ENCRYPTION_KEY);
}

function parseDecryptionKeys(): Buffer[] {
    const keys: Buffer[] = [];
    const primary = decodeKeyMaterial(process.env.BILLMINT_DATA_ENCRYPTION_KEY);
    if (primary) keys.push(primary);
    const prev = decodeKeyMaterial(process.env.BILLMINT_DATA_ENCRYPTION_KEY_PREV);
    if (prev) keys.push(prev);
    return keys;
}

export function isFieldEncryptionEnabled(): boolean {
    return parseEncryptionKey() !== null;
}

export function isEncryptedField(value: unknown): value is string {
    return typeof value === "string" && value.startsWith(ENC_PREFIX);
}

/**
 * Encrypts a non-empty string with AES-256-GCM.
 * Fails closed in production if BILLMINT_DATA_ENCRYPTION_KEY is missing or malformed.
 */
export function encryptField(plaintext: string): string {
    if (!plaintext || isEncryptedField(plaintext)) return plaintext;
    const key = parseEncryptionKey();
    if (!key) {
        if (isStrictProduction()) {
            throw new FieldEncryptionConfigError(
                "BILLMINT_DATA_ENCRYPTION_KEY is missing or invalid in production."
            );
        }
        return plaintext;
    }

    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, {
        authTagLength: AUTH_TAG_LENGTH,
    });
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
 * Throws `FieldDecryptionError` on missing key, malformed envelope, or auth failure
 * so callers never silently overwrite stored PII with an empty string.
 */
export function decryptField(value: string): string {
    if (!isEncryptedField(value)) return value;
    const keys = parseDecryptionKeys();
    if (keys.length === 0) {
        throw new FieldDecryptionError(
            "Encrypted field encountered but BILLMINT_DATA_ENCRYPTION_KEY is unset or invalid."
        );
    }

    const parts = value.slice(ENC_PREFIX.length).split(":");
    if (parts.length !== 3) {
        throw new FieldDecryptionError("Malformed AES-256-GCM field envelope.");
    }

    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const ciphertext = Buffer.from(parts[2], "base64");
    if (iv.length !== IV_LENGTH || tag.length !== AUTH_TAG_LENGTH) {
        throw new FieldDecryptionError("Invalid AES-256-GCM IV or authentication tag length.");
    }

    for (const key of keys) {
        try {
            const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, {
                authTagLength: AUTH_TAG_LENGTH,
            });
            decipher.setAuthTag(tag);
            const decrypted = Buffer.concat([
                decipher.update(ciphertext),
                decipher.final(),
            ]);
            return decrypted.toString("utf8");
        } catch {
            // Try previous rotated key if configured
        }
    }

    throw new FieldDecryptionError("Failed to decrypt AES-256-GCM field.");
}

/**
 * Encrypts specified string keys in a shallow object (returns a shallow clone).
 * Fails closed in production if BILLMINT_DATA_ENCRYPTION_KEY is missing or malformed.
 */
export function encryptObjectFields<T extends Record<string, unknown>>(
    obj: T,
    keys: readonly string[]
): T {
    if (!obj || typeof obj !== "object") return obj;
    const hasNonEmptyString = keys.some((k) => {
        const val = obj[k];
        return typeof val === "string" && val.trim().length > 0;
    });
    if (!hasNonEmptyString) return obj;

    if (!isFieldEncryptionEnabled()) {
        if (isStrictProduction()) {
            throw new FieldEncryptionConfigError(
                "BILLMINT_DATA_ENCRYPTION_KEY is missing or invalid in production."
            );
        }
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
 * Derives a domain-separated 32-byte HMAC key via HKDF-SHA256.
 * Prefers dedicated `BILLMINT_HMAC_SECRET`, falling back to `BETTER_AUTH_SECRET`.
 * Never uses hardcoded fallback salts in production.
 */
export function deriveHmacKey(purpose: string): Buffer {
    const dedicated = process.env.BILLMINT_HMAC_SECRET?.trim();
    const authSecret = process.env.BETTER_AUTH_SECRET?.trim();
    const master = dedicated
        ? Buffer.from(dedicated, "utf8")
        : authSecret
          ? Buffer.from(authSecret, "utf8")
          : null;

    if (!master) {
        if (isStrictProduction()) {
            throw new FieldEncryptionConfigError(
                "BILLMINT_HMAC_SECRET or BETTER_AUTH_SECRET must be set in production."
            );
        }
        return Buffer.from(
            crypto.hkdfSync(
                "sha256",
                DEV_EPHEMERAL_HMAC_SECRET,
                Buffer.alloc(0),
                Buffer.from(`billmint:hmac:v1:${purpose}`, "utf8"),
                32
            )
        );
    }

    return Buffer.from(
        crypto.hkdfSync(
            "sha256",
            master,
            Buffer.alloc(0),
            Buffer.from(`billmint:hmac:v1:${purpose}`, "utf8"),
            32
        )
    );
}

/**
 * Deterministic domain-separated HMAC-SHA256 hash for correlating email/IP in logs
 * without storing raw personal identifiers.
 */
export function hashEmailForLog(email: string): string {
    const key = deriveHmacKey("dpdp-email");
    return crypto
        .createHmac("sha256", key)
        .update(email.trim().toLowerCase(), "utf8")
        .digest("hex")
        .slice(0, 24);
}

export function hashIpForLog(ip: string): string {
    const key = deriveHmacKey("dpdp-ip");
    return crypto
        .createHmac("sha256", key)
        .update(ip.trim(), "utf8")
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
