/**
 * Generates an Ed25519 keypair for signing & verifying Web unlock receipts:
 *   node workers/license-api/scripts/keygen.mjs
 *
 * Keep ED25519_PRIVATE_KEY_PKCS8_B64 secret in Cloudflare Workers (`wrangler secret put`).
 * Set VITE_LICENSE_PUBLIC_KEY in your frontend build environment (GitHub Actions repository variable).
 */

function toBase64Url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

const { privateKey, publicKey } = await crypto.subtle.generateKey(
  { name: 'Ed25519' },
  true,
  ['sign', 'verify']
);

const pkcs8 = await crypto.subtle.exportKey('pkcs8', privateKey);
const rawPub = await crypto.subtle.exportKey('raw', publicKey);

console.log('# 1. Store privately in Cloudflare Worker secret (NEVER commit this!):');
console.log(`ED25519_PRIVATE_KEY_PKCS8_B64=${toBase64Url(pkcs8)}\n`);
console.log('# 2. Set as public frontend build env var (GitHub Actions / .env.production):');
console.log(`VITE_LICENSE_PUBLIC_KEY=${toBase64Url(rawPub)}`);
