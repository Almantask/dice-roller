export interface KvNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

export interface LicenseWorkerEnv {
  LICENSE_KV: KvNamespaceLike;
  /** Base64url-encoded PKCS#8 Ed25519 private key (generated via scripts/keygen.mjs). */
  ED25519_PRIVATE_KEY_PKCS8_B64: string;
  /** Google Cloud service account JSON with read-only Android Publisher permission. */
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  /** Android applicationId (defaults to lt.zemaitija.kauliukai). */
  ANDROID_PACKAGE_NAME?: string;
  /** Allowed CORS origin (defaults to *). */
  ALLOWED_ORIGIN?: string;
}

export type PlayPurchaseVerifier = (params: {
  packageName: string;
  productId: string;
  purchaseToken: string;
  env: LicenseWorkerEnv;
}) => Promise<boolean>;

const EARLY_SUPPORTER_PRODUCT_ID = 'early_supporter_pack';
const DEFAULT_PACKAGE_NAME = 'lt.zemaitija.kauliukai';
const CODES_PER_PURCHASE = 3;
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_BODY_REGEX = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/;

interface StoredPurchaseRecord {
  productId: string;
  createdAt: number;
  codes: string[];
}

interface StoredCodeRecord {
  purchaseHash: string;
  createdAt: number;
  redeemedByDeviceHash: string | null;
  redeemedAt: number | null;
}

function normalizeCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, '');
  const body = cleaned.startsWith('ZK') && cleaned.length === 14 ? cleaned.slice(2) : cleaned;
  if (!CODE_BODY_REGEX.test(body)) return null;
  return `ZK-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

function generateUnlockCode(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let body = '';
  for (let i = 0; i < 12; i++) {
    body += CODE_ALPHABET[bytes[i]! & 31]!;
  }
  return `ZK-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(input: string): Uint8Array {
  const cleaned = input.trim().replace(/\s+/g, '');
  const padded = cleaned.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((cleaned.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const arr = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < arr.length; i++) {
    hex += arr[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export async function signEntitlementReceipt(
  payload: {
    v: 1;
    productId: string;
    code: string;
    deviceHash: string;
    issuedAt: number;
  },
  privateKeyPkcs8B64Url: string
): Promise<string> {
  const pkcs8 = decodeBase64Url(privateKeyPkcs8B64Url);
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8.buffer.slice(pkcs8.byteOffset, pkcs8.byteOffset + pkcs8.byteLength) as ArrayBuffer,
    { name: 'Ed25519' },
    false,
    ['sign']
  );
  const payloadB64 = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${encodeBase64Url(new Uint8Array(sig))}`;
}

function pemToPkcs8Bytes(pem: string): Uint8Array {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function fetchGooglePlayAccessToken(serviceAccountJson: string): Promise<string | null> {
  const sa = JSON.parse(serviceAccountJson) as {
    client_email?: string;
    private_key?: string;
    token_uri?: string;
  };
  if (!sa.client_email || !sa.private_key) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const headerB64 = encodeBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claimsB64 = encodeBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/androidpublisher',
        aud: tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );
  const unsignedJwt = `${headerB64}.${claimsB64}`;
  const pkcs8 = pemToPkcs8Bytes(sa.private_key);
  const rsaKey = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8.buffer.slice(pkcs8.byteOffset, pkcs8.byteOffset + pkcs8.byteLength) as ArrayBuffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    rsaKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const assertion = `${unsignedJwt}.${encodeBase64Url(new Uint8Array(sig))}`;

  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { access_token?: string };
  return typeof body.access_token === 'string' ? body.access_token : null;
}

const defaultPlayPurchaseVerifier: PlayPurchaseVerifier = async ({
  packageName,
  productId,
  purchaseToken,
  env,
}) => {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) return false;
  try {
    const accessToken = await fetchGooglePlayAccessToken(env.GOOGLE_SERVICE_ACCOUNT_JSON);
    if (!accessToken) return false;
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(
      packageName
    )}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { purchaseState?: number };
    // Google Play ProductPurchase: purchaseState === 0 means Purchased (1 = Canceled, 2 = Pending)
    return data.purchaseState === 0;
  } catch {
    return false;
  }
};

function corsHeaders(env: LicenseWorkerEnv): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function jsonResponse(status: number, body: unknown, env: LicenseWorkerEnv): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(env),
    },
  });
}

export async function handleLicenseRequest(
  request: Request,
  env: LicenseWorkerEnv,
  verifyPlayPurchase: PlayPurchaseVerifier = defaultPlayPurchaseVerifier
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(env) });
  }
  if (request.method !== 'POST') {
    return jsonResponse(405, { ok: false, error: 'method_not_allowed' }, env);
  }

  const url = new URL(request.url);

  if (url.pathname === '/v1/play/claim-codes') {
    const body = (await request.json().catch(() => null)) as {
      productId?: unknown;
      purchaseToken?: unknown;
    } | null;
    const productId = typeof body?.productId === 'string' ? body.productId : '';
    const purchaseToken = typeof body?.purchaseToken === 'string' ? body.purchaseToken.trim() : '';

    if (productId !== EARLY_SUPPORTER_PRODUCT_ID || purchaseToken.length < 8) {
      return jsonResponse(400, { ok: false, error: 'invalid_request' }, env);
    }

    const purchaseHash = await sha256Hex(`play:${productId}:${purchaseToken}`);
    const purchaseKey = `purchase:${purchaseHash}`;
    const existingRaw = await env.LICENSE_KV.get(purchaseKey);

    if (existingRaw) {
      const existing = JSON.parse(existingRaw) as StoredPurchaseRecord;
      const codes = await Promise.all(
        existing.codes.map(async (code) => {
          const recRaw = await env.LICENSE_KV.get(`code:${code}`);
          const rec = recRaw ? (JSON.parse(recRaw) as StoredCodeRecord) : null;
          return {
            code,
            redeemed: Boolean(rec?.redeemedByDeviceHash),
          };
        })
      );
      return jsonResponse(200, { ok: true, codes }, env);
    }

    const packageName = env.ANDROID_PACKAGE_NAME || DEFAULT_PACKAGE_NAME;
    const valid = await verifyPlayPurchase({
      packageName,
      productId,
      purchaseToken,
      env,
    });
    if (!valid) {
      return jsonResponse(403, { ok: false, error: 'verification_failed' }, env);
    }

    const now = Date.now();
    const mintedCodes: string[] = [];
    while (mintedCodes.length < CODES_PER_PURCHASE) {
      const candidate = generateUnlockCode();
      if (mintedCodes.includes(candidate)) continue;
      const collision = await env.LICENSE_KV.get(`code:${candidate}`);
      if (collision) continue;
      mintedCodes.push(candidate);
    }

    for (const code of mintedCodes) {
      const codeRecord: StoredCodeRecord = {
        purchaseHash,
        createdAt: now,
        redeemedByDeviceHash: null,
        redeemedAt: null,
      };
      await env.LICENSE_KV.put(`code:${code}`, JSON.stringify(codeRecord));
    }

    const purchaseRecord: StoredPurchaseRecord = {
      productId,
      createdAt: now,
      codes: mintedCodes,
    };
    await env.LICENSE_KV.put(purchaseKey, JSON.stringify(purchaseRecord));

    return jsonResponse(
      200,
      {
        ok: true,
        codes: mintedCodes.map((code) => ({ code, redeemed: false })),
      },
      env
    );
  }

  if (url.pathname === '/v1/codes/redeem') {
    const body = (await request.json().catch(() => null)) as {
      code?: unknown;
      deviceId?: unknown;
    } | null;
    const normalizedCode = typeof body?.code === 'string' ? normalizeCode(body.code) : null;
    const deviceId = typeof body?.deviceId === 'string' ? body.deviceId.trim() : '';

    if (!normalizedCode || deviceId.length < 16) {
      return jsonResponse(400, { ok: false, error: 'invalid_code' }, env);
    }

    const codeKey = `code:${normalizedCode}`;
    const rawRecord = await env.LICENSE_KV.get(codeKey);
    if (!rawRecord) {
      return jsonResponse(404, { ok: false, error: 'invalid_code' }, env);
    }

    const record = JSON.parse(rawRecord) as StoredCodeRecord;
    const deviceHash = await sha256Hex(deviceId);

    if (record.redeemedByDeviceHash && record.redeemedByDeviceHash !== deviceHash) {
      return jsonResponse(409, { ok: false, error: 'already_used' }, env);
    }

    const now = Date.now();
    if (!record.redeemedByDeviceHash) {
      record.redeemedByDeviceHash = deviceHash;
      record.redeemedAt = now;
      await env.LICENSE_KV.put(codeKey, JSON.stringify(record));
    }

    const receipt = await signEntitlementReceipt(
      {
        v: 1,
        productId: EARLY_SUPPORTER_PRODUCT_ID,
        code: normalizedCode,
        deviceHash,
        issuedAt: now,
      },
      env.ED25519_PRIVATE_KEY_PKCS8_B64
    );

    return jsonResponse(200, { ok: true, code: normalizedCode, receipt }, env);
  }

  return jsonResponse(404, { ok: false, error: 'not_found' }, env);
}

export default {
  fetch(request: Request, env: LicenseWorkerEnv): Promise<Response> {
    return handleLicenseRequest(request, env);
  },
};
