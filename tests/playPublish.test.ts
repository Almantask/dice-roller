import { describe, expect, it } from 'vitest';
import {
  buildTrackReleasePayload,
  hasJarSignatureBlock,
  publishBundleToGooglePlay,
} from '../scripts/play-publish.mjs';

/** Builds a minimal valid ZIP archive with the given entry filenames for Central Directory testing. */
function buildMinimalZip(entryNames: string[]): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const name of entryNames) {
    const nameBytes = encoder.encode(name);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    localChunks.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory file header signature
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true); // Relative offset of local header
    central.set(nameBytes, 46);
    centralChunks.push(central);

    offset += local.length;
  }

  const centralSize = centralChunks.reduce((sum, c) => sum + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // EOCD signature
  ev.setUint16(8, entryNames.length, true);
  ev.setUint16(10, entryNames.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of localChunks) {
    out.set(c, pos);
    pos += c.length;
  }
  for (const c of centralChunks) {
    out.set(c, pos);
    pos += c.length;
  }
  out.set(eocd, pos);
  return out;
}

async function generateTestServiceAccountJson(): Promise<string> {
  const { privateKey } = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey));
  let binary = '';
  for (let i = 0; i < pkcs8.length; i++) binary += String.fromCharCode(pkcs8[i]!);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(binary)}\n-----END PRIVATE KEY-----\n`;
  return JSON.stringify({
    client_email: 'play-ci@zemaiciu-kauliukai.iam.gserviceaccount.com',
    private_key: pem,
    token_uri: 'https://oauth2.googleapis.com/token',
  });
}

describe('Google Play CI/CD publisher (scripts/play-publish.mjs)', () => {
  it('detects signed vs unsigned .aab archives via ZIP Central Directory', () => {
    const unsignedAab = buildMinimalZip(['base/manifest/AndroidManifest.xml', 'BundleConfig.pb']);
    expect(hasJarSignatureBlock(unsignedAab)).toBe(false);

    const signedRsaAab = buildMinimalZip([
      'base/manifest/AndroidManifest.xml',
      'META-INF/MANIFEST.MF',
      'META-INF/CERT.SF',
      'META-INF/CERT.RSA',
    ]);
    expect(hasJarSignatureBlock(signedRsaAab)).toBe(true);

    const signedEcAab = buildMinimalZip(['BundleConfig.pb', 'META-INF/KEY.EC']);
    expect(hasJarSignatureBlock(signedEcAab)).toBe(true);
  });

  it('builds valid track payloads for completed, draft, and staged rollouts with bilingual notes', () => {
    const completed = buildTrackReleasePayload({
      track: 'alpha',
      versionCode: 492100,
      releaseStatus: 'completed',
      notesEn: '  Added Early Supporter Pack  ',
      notesLt: '  Pridėtas ankstyvojo rėmėjo rinkinys  ',
    });
    expect(completed).toEqual({
      track: 'alpha',
      releases: [
        {
          versionCodes: ['492100'],
          status: 'completed',
          releaseNotes: [
            { language: 'en-US', text: 'Added Early Supporter Pack' },
            { language: 'lt', text: 'Pridėtas ankstyvojo rėmėjo rinkinys' },
          ],
        },
      ],
    });

    const staged = buildTrackReleasePayload({
      track: 'production',
      versionCode: 492200,
      releaseStatus: 'inProgress',
      rolloutFraction: '0.25',
    });
    expect(staged.releases[0]?.userFraction).toBe(0.25);

    expect(() =>
      buildTrackReleasePayload({
        track: 'production',
        versionCode: 1,
        releaseStatus: 'inProgress',
        rolloutFraction: '1.0',
      })
    ).toThrow(/rollout fraction/);

    expect(() =>
      buildTrackReleasePayload({
        track: 'unknown_track',
        versionCode: 1,
      })
    ).toThrow(/Invalid Google Play track/);
  });

  it('refuses unsigned bundles before making any Google Play API call', async () => {
    const unsignedAab = buildMinimalZip(['BundleConfig.pb']);
    let networkCalls = 0;
    const mockFetch: typeof fetch = async () => {
      networkCalls++;
      return new Response('{}', { status: 200 });
    };

    await expect(
      publishBundleToGooglePlay({
        aabBytes: unsignedAab,
        accessToken: 'tok',
        fetchImpl: mockFetch,
      })
    ).rejects.toThrow(/unsigned/i);
    expect(networkCalls).toBe(0);
  });

  it('mints RS256 OAuth2 token, uploads signed AAB, assigns track, and retries draft commit fallback', async () => {
    const signedAab = buildMinimalZip(['BundleConfig.pb', 'META-INF/RELEASE.RSA']);
    const saJson = await generateTestServiceAccountJson();
    const calls: Array<{ method: string; url: string; bodyText?: string }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      const bodyText =
        typeof init?.body === 'string'
          ? init.body
          : init?.body instanceof URLSearchParams
            ? init.body.toString()
            : undefined;
      calls.push({ method, url, bodyText });

      if (url === 'https://oauth2.googleapis.com/token') {
        expect(bodyText).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
        return new Response(JSON.stringify({ access_token: 'ya29.test-token' }), { status: 200 });
      }
      if (url.endsWith('/applications/lt.zemaitija.kauliukai/edits') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'edit-42' }), { status: 200 });
      }
      if (url.includes('/upload/androidpublisher/v3/') && url.endsWith('/edits/edit-42/bundles?uploadType=media')) {
        return new Response(JSON.stringify({ versionCode: 501234, sha256: 'abc123sha' }), { status: 200 });
      }
      if (url.endsWith('/edits/edit-42/tracks/alpha') && method === 'PUT') {
        return new Response(bodyText ?? '{}', { status: 200 });
      }
      if (url.endsWith('/edits/edit-42:commit') && method === 'POST') {
        return new Response(
          JSON.stringify({
            error: {
              message:
                'Changes cannot be sent for review automatically. Please set the query parameter changesNotSentForReview to true.',
            },
          }),
          { status: 400 }
        );
      }
      if (url.endsWith('/edits/edit-42:commit?changesNotSentForReview=true') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'edit-42' }), { status: 200 });
      }
      return new Response('unexpected url: ' + url, { status: 500 });
    };

    const result = await publishBundleToGooglePlay({
      aabBytes: signedAab,
      packageName: 'lt.zemaitija.kauliukai',
      track: 'alpha',
      releaseStatus: 'completed',
      notesEn: 'Initial closed test build',
      notesLt: 'Pirmoji uždaro testavimo versija',
      serviceAccountJson: saJson,
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({
      editId: 'edit-42',
      packageName: 'lt.zemaitija.kauliukai',
      track: 'alpha',
      releaseStatus: 'completed',
      versionCode: 501234,
      sha256: 'abc123sha',
      changesNotSentForReview: true,
    });
    expect(calls).toHaveLength(6);
  });
});
