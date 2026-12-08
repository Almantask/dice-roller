export const EARLY_SUPPORTER_PRODUCT_ID = 'early_supporter_pack';

/** Unambiguous 32-character alphabet (omits 0, O, 1, I) — 5 bits/char, 12 chars = 60 bits of entropy. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const CODE_BODY_REGEX = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/;

export interface SignedEntitlementReceiptPayload {
  v: 1;
  productId: string;
  code: string;
  deviceHash: string;
  issuedAt: number;
}

/**
 * Normalizes user-typed unlock codes (case-insensitive, ignores spaces/hyphens, accepts with or
 * without leading `ZK`) into canonical `ZK-XXXX-XXXX-XXXX`, or returns `null` if malformed.
 */
export function normalizeUnlockCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, '');
  const body = cleaned.startsWith('ZK') && cleaned.length === 14 ? cleaned.slice(2) : cleaned;
  if (!CODE_BODY_REGEX.test(body)) return null;
  return `ZK-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64Url(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const arr = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < arr.length; i++) {
    hex += arr[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

function configuredPublicKeyB64Url(): string {
  const envVal = (import.meta as unknown as { env?: Record<string, unknown> }).env?.VITE_LICENSE_PUBLIC_KEY;
  return typeof envVal === 'string' ? envVal.trim() : '';
}

/**
 * Verifies a `<payloadB64Url>.<ed25519SigB64Url>` Web unlock receipt offline via Web Crypto and
 * confirms it belongs to this browser's `deviceId` and product.
 */
export async function verifyEntitlementReceipt(
  token: string,
  deviceId: string,
  publicKeyB64Url: string = configuredPublicKeyB64Url()
): Promise<SignedEntitlementReceiptPayload | null> {
  if (!token || !deviceId || !publicKeyB64Url) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || token.indexOf('.', dot + 1) !== -1) return null;

  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);

  const pubKeyBytes = decodeBase64Url(publicKeyB64Url);
  const sigBytes = decodeBase64Url(sigB64);
  const payloadBytes = decodeBase64Url(payloadB64);
  if (!pubKeyBytes || pubKeyBytes.length !== 32 || !sigBytes || sigBytes.length !== 64 || !payloadBytes) {
    return null;
  }

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      pubKeyBytes.buffer.slice(pubKeyBytes.byteOffset, pubKeyBytes.byteOffset + pubKeyBytes.byteLength) as ArrayBuffer,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const signedData = new TextEncoder().encode(payloadB64);
    const valid = await crypto.subtle.verify(
      { name: 'Ed25519' },
      key,
      sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
      signedData
    );
    if (!valid) return null;

    const parsed: unknown = JSON.parse(new TextDecoder().decode(payloadBytes));
    if (!parsed || typeof parsed !== 'object') return null;
    const rec = parsed as Partial<SignedEntitlementReceiptPayload>;
    if (
      rec.v !== 1 ||
      rec.productId !== EARLY_SUPPORTER_PRODUCT_ID ||
      typeof rec.code !== 'string' ||
      normalizeUnlockCode(rec.code) === null ||
      typeof rec.deviceHash !== 'string' ||
      typeof rec.issuedAt !== 'number'
    ) {
      return null;
    }

    const expectedDeviceHash = await sha256Hex(deviceId);
    if (rec.deviceHash !== expectedDeviceHash) return null;

    return {
      v: 1,
      productId: rec.productId,
      code: normalizeUnlockCode(rec.code)!,
      deviceHash: rec.deviceHash,
      issuedAt: rec.issuedAt,
    };
  } catch {
    return null;
  }
}
