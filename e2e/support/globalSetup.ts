import { createServer, type IncomingMessage } from 'node:http';
import {
  handleLicenseRequest,
  type KvNamespaceLike,
  type LicenseWorkerEnv,
} from '../../workers/license-api/src/index';

class E2eMemoryKv implements KvNamespaceLike {
  private readonly store = new Map<string, string>();

  public async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  public async put(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  public clear(): void {
    this.store.clear();
  }
}

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const port = Number(process.env.E2E_LICENSE_PORT || 18787);
  const privateKeyB64 = process.env.E2E_ED25519_PRIVATE_KEY || '';
  if (!privateKeyB64) {
    throw new Error('Missing E2E_ED25519_PRIVATE_KEY in globalSetup');
  }

  const kv = new E2eMemoryKv();
  const workerEnv: LicenseWorkerEnv = {
    LICENSE_KV: kv,
    ED25519_PRIVATE_KEY_PKCS8_B64: privateKeyB64,
    ANDROID_PACKAGE_NAME: 'lt.zemaitija.kauliukai',
    ALLOWED_ORIGIN: '*',
  };

  const server = createServer(async (req, res) => {
    try {
      const url = `http://127.0.0.1:${port}${req.url || '/'}`;

      // Test-only helper to wipe in-memory KV between E2E tests
      if (req.method === 'POST' && req.url === '/__e2e/reset') {
        kv.clear();
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      const bodyBuf =
        req.method === 'POST' || req.method === 'PUT' ? await readRequestBody(req) : undefined;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }

      const fetchReq = new Request(url, {
        method: req.method,
        headers,
        body: bodyBuf && bodyBuf.length > 0 ? new Uint8Array(bodyBuf) : undefined,
      });

      const workerRes = await handleLicenseRequest(
        fetchReq,
        workerEnv,
        async ({ productId, purchaseToken }) => {
          return (
            productId === 'early_supporter_pack' &&
            purchaseToken.startsWith('e2e-valid-play-token-')
          );
        }
      );

      const outHeaders: Record<string, string> = {};
      workerRes.headers.forEach((val, key) => {
        outHeaders[key] = val;
      });
      res.writeHead(workerRes.status, outHeaders);
      const resBytes = Buffer.from(await workerRes.arrayBuffer());
      res.end(resBytes);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(err) }));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });

  return async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}
