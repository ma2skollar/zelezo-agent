import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export type SealedSecret = {
  encryptedApiKey: string;
  keyNonce: string;
  keyTag: string;
};

export function resolveSecret(configured: string | undefined): string {
  const value = configured?.trim();
  if (value && value.length >= 32) return value;
  if (value) {
    console.warn("ZELEZO_SECRET_KEY must be at least 32 characters. Saved keys will not reopen after a restart.");
  }
  return randomBytes(32).toString("hex");
}

function keyFrom(secret: string): Buffer {
  return createHash("sha256").update(secret).digest();
}

export function sealSecret(plain: string, secret: string): SealedSecret {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), nonce);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return {
    encryptedApiKey: ciphertext.toString("base64"),
    keyNonce: nonce.toString("base64"),
    keyTag: cipher.getAuthTag().toString("base64"),
  };
}

export function openSecret(sealed: SealedSecret, secret: string): string {
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(sealed.keyNonce, "base64"));
  decipher.setAuthTag(Buffer.from(sealed.keyTag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(sealed.encryptedApiKey, "base64")),
    decipher.final(),
  ]);
  return plain.toString("utf8");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function mintRawToken(): string {
  return `zl_live_${randomBytes(24).toString("base64url")}`;
}
