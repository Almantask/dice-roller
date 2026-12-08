# Žemaičių Kauliukai — 3-Code License Worker (Cloudflare Workers + KV)

Validates Google Play `early_supporter_pack` purchases, idempotently mints **3 single-use Web unlock codes** (`ZK-XXXX-XXXX-XXXX`) per purchase, and issues **Ed25519-signed offline receipts** when redeemed on the Web app.

## One-Time Setup

1. **Create the KV namespace:**
   ```bash
   cd workers/license-api
   npx wrangler kv namespace create LICENSE_KV
   ```
   Paste the printed `id` into `wrangler.toml`.

2. **Generate your Ed25519 signing keypair:**
   ```bash
   node scripts/keygen.mjs
   ```
   - Save the private key as a Cloudflare secret:
     ```bash
     npx wrangler secret put ED25519_PRIVATE_KEY_PKCS8_B64
     ```
   - Save `VITE_LICENSE_PUBLIC_KEY` as a GitHub Actions repository variable (Settings → Secrets and variables → Actions → Variables) and in `.env.production` for local release builds.

3. **Connect Google Play purchase verification:**
   Create a Google Cloud service account with **View financial data / View app information** access in Google Play Console (Users and permissions), download its JSON key, and store it as a Worker secret:
   ```bash
   npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON
   ```

4. **Deploy the Worker:**
   ```bash
   npx wrangler deploy
   ```
   Set the deployed URL (e.g. `https://zemaiciu-kauliukai-license.<your-subdomain>.workers.dev`) as `VITE_LICENSE_API_URL` in GitHub Actions Variables and `.env.production`.

5. **Create the Google Play In-App Product:**
   In **Google Play Console → Monetize with Play → Products → One-time products**:
   - **Product ID:** `early_supporter_pack`
   - **Name:** `Early Supporter Pack`
   - **Price:** `$1.99` USD (auto-converted across local currencies)
   - Activate the purchase option.
