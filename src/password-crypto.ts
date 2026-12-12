import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const PASSWORD_KEY_ENV = "ROSQL_KEY";
const VERSION = "v1";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;

export class PasswordCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PasswordCryptoError";
  }
}

function decodeKey(raw: string, envName: string): Buffer {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length % 4 === 1) {
    throw new PasswordCryptoError(`${envName} must be base64 for 32 bytes`);
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== KEY_LENGTH) throw new PasswordCryptoError(`${envName} must be base64 for 32 bytes`);
  return key;
}

export function keyFromEnv(env: Record<string, string | undefined>, envName = PASSWORD_KEY_ENV): Buffer {
  const raw = env[envName];
  if (!raw) throw new PasswordCryptoError(`${envName} is not set`);
  return decodeKey(raw, envName);
}

/** `v1:` plus base64 of nonce, ciphertext, and the GCM tag. */
export function encryptPassword(password: string, key: Buffer): string {
  if (key.length !== KEY_LENGTH) throw new PasswordCryptoError("encryption key must be 32 bytes");
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  const token = Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString("base64");
  return `${VERSION}:${token}`;
}

export function decryptPassword(token: string, key: Buffer): string {
  if (key.length !== KEY_LENGTH) throw new PasswordCryptoError("password_encrypted could not be decrypted");
  if (!token.startsWith(`${VERSION}:`)) throw new PasswordCryptoError("password_encrypted must start with v1:");
  const body = token.slice(VERSION.length + 1);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) {
    throw new PasswordCryptoError("password_encrypted could not be decrypted");
  }
  const blob = Buffer.from(body, "base64");
  if (blob.length < IV_LENGTH + TAG_LENGTH) {
    throw new PasswordCryptoError("password_encrypted could not be decrypted");
  }
  const iv = blob.subarray(0, IV_LENGTH);
  const tag = blob.subarray(blob.length - TAG_LENGTH);
  const ciphertext = blob.subarray(IV_LENGTH, blob.length - TAG_LENGTH);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return new TextDecoder("utf-8", { fatal: true }).decode(plain);
  } catch {
    throw new PasswordCryptoError("password_encrypted could not be decrypted");
  }
}
