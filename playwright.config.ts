import { generateKeyPairSync } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

const LICENSE_PORT = 18787;
const WEB_PORT = 4173;

// Generate an ephemeral Ed25519 keypair once in the main runner process and share via env
if (!process.env.E2E_ED25519_PRIVATE_KEY || !process.env.VITE_LICENSE_PUBLIC_KEY) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'der' });
  const pubJwk = publicKey.export({ format: 'jwk' });
  process.env.E2E_ED25519_PRIVATE_KEY = Buffer.from(pkcs8).toString('base64url');
  process.env.VITE_LICENSE_PUBLIC_KEY = String(pubJwk.x);
}

process.env.E2E_LICENSE_PORT = String(LICENSE_PORT);
process.env.VITE_LICENSE_API_URL = `http://127.0.0.1:${LICENSE_PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // Software rendering plays a roll in slow motion (a frame never advances it more than 50 ms)
  timeout: 240_000,
  expect: {
    timeout: 15_000,
  },
  reporter: process.env.CI ? 'github' : 'list',
  globalSetup: './e2e/support/globalSetup.ts',
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: 'retain-on-failure',
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--enable-unsafe-swiftshader',
      ],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
    url: `http://127.0.0.1:${WEB_PORT}`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      ...process.env,
      VITE_REQUIRE_UNLOCK: 'true',
      VITE_LICENSE_API_URL: process.env.VITE_LICENSE_API_URL!,
      VITE_LICENSE_PUBLIC_KEY: process.env.VITE_LICENSE_PUBLIC_KEY!,
    },
  },
});
