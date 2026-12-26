const AAD_TEXT = "healthy-ted-status-site/v1";
const MIN_ITERATIONS = 600_000;

function decodeBase64(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`Invalid ${label}`);
  }
  let binary;
  try {
    binary = atob(value);
  } catch {
    throw new TypeError(`Invalid ${label}`);
  }
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function validateEnvelope(envelope) {
  if (!envelope || typeof envelope !== "object" || envelope.v !== 1) {
    throw new TypeError("Unsupported encrypted data version");
  }
  if (envelope.cipher !== "AES-256-GCM") {
    throw new TypeError("Unsupported encrypted data cipher");
  }
  if (envelope.aad !== AAD_TEXT) {
    throw new TypeError("Invalid encrypted data authentication label");
  }
  const kdf = envelope.kdf;
  if (!kdf || kdf.name !== "PBKDF2-SHA256") {
    throw new TypeError("Unsupported encrypted data key derivation");
  }
  if (!Number.isSafeInteger(kdf.iterations) || kdf.iterations < MIN_ITERATIONS) {
    throw new TypeError("Encrypted data key derivation is too weak");
  }
  const salt = decodeBase64(kdf.salt, "salt");
  const iv = decodeBase64(envelope.iv, "initialization vector");
  const ciphertext = decodeBase64(envelope.ct, "ciphertext");
  if (salt.byteLength !== 16 || iv.byteLength !== 12 || ciphertext.byteLength < 16) {
    throw new TypeError("Invalid encrypted data parameters");
  }
  return { salt, iv, ciphertext, iterations: kdf.iterations };
}

export function envelopeSaltKey(envelope) {
  const { salt } = validateEnvelope(envelope);
  return Array.from(salt, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function deriveDecryptionKey(envelope, passphrase, cryptoImpl = globalThis.crypto) {
  const { salt, iterations } = validateEnvelope(envelope);
  if (typeof passphrase !== "string" || passphrase.length === 0) {
    throw new TypeError("A passphrase is required");
  }
  const subtle = cryptoImpl?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto is unavailable");
  }
  const material = await subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
}

export async function decryptWithKey(envelope, key, cryptoImpl = globalThis.crypto) {
  const { iv, ciphertext } = validateEnvelope(envelope);
  const subtle = cryptoImpl?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto is unavailable");
  }
  const plaintext = await subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: new TextEncoder().encode(envelope.aad),
      tagLength: 128,
    },
    key,
    ciphertext,
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
}

export async function decryptEnvelope(envelope, passphrase, cryptoImpl = globalThis.crypto) {
  const key = await deriveDecryptionKey(envelope, passphrase, cryptoImpl);
  return decryptWithKey(envelope, key, cryptoImpl);
}
