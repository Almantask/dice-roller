#!/usr/bin/env node
/**
 * Zero-dependency Google Play Android Publisher v3 uploader for signed .aab bundles.
 *
 * Flow:
 *   1. Verify the .aab archive contains a JAR signing block (META-INF/*.RSA|*.EC|*.DSA)
 *   2. Exchange GOOGLE_PLAY_SERVICE_ACCOUNT_JSON RS256 JWT for an OAuth2 access token
 *   3. Create an AppEdit -> upload .aab -> assign to track -> commit AppEdit
 *      (with automatic ?changesNotSentForReview=true fallback for draft Play Console apps)
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const VALID_TRACKS = new Set(['internal', 'alpha', 'beta', 'production']);
const VALID_STATUSES = new Set(['completed', 'draft', 'inProgress', 'halted']);
const MAX_RELEASE_NOTE_CHARS = 500;

export function hasJarSignatureBlock(zipBuffer) {
  const buf = Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer);
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return false;

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  let ptr = buf.readUInt32LE(eocdOffset + 16);

  for (let e = 0; e < totalEntries && ptr + 46 <= buf.length; e++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    if (/^META-INF\/[^/]+\.(RSA|EC|DSA)$/i.test(name)) {
      return true;
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return false;
}

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function pemToPkcs8Buffer(pem) {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  return Buffer.from(b64, 'base64');
}

export async function mintServiceAccountAccessToken(serviceAccountJson, fetchImpl = fetch) {
  const sa = typeof serviceAccountJson === 'string' ? JSON.parse(serviceAccountJson) : serviceAccountJson;
  if (!sa?.client_email || !sa?.private_key) {
    throw new Error('Service account JSON is missing client_email or private_key.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimsB64 = toBase64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsignedJwt = `${headerB64}.${claimsB64}`;
  const pkcs8 = pemToPkcs8Buffer(sa.private_key);
  const rsaKey = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8.buffer.slice(pkcs8.byteOffset, pkcs8.byteOffset + pkcs8.byteLength),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    rsaKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const assertion = `${unsignedJwt}.${toBase64Url(new Uint8Array(sig))}`;

  const res = await fetchImpl(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OAuth2 token exchange failed (HTTP ${res.status}): ${errText}`);
  }
  const data = await res.json();
  if (!data?.access_token) {
    throw new Error('OAuth2 response did not contain an access_token.');
  }
  return data.access_token;
}

export function buildTrackReleasePayload({
  track,
  versionCode,
  releaseStatus = 'completed',
  rolloutFraction,
  notesEn,
  notesLt,
}) {
  if (!VALID_TRACKS.has(track)) {
    throw new Error(`Invalid Google Play track "${track}". Expected one of: ${[...VALID_TRACKS].join(', ')}`);
  }
  if (!VALID_STATUSES.has(releaseStatus)) {
    throw new Error(
      `Invalid release status "${releaseStatus}". Expected one of: ${[...VALID_STATUSES].join(', ')}`
    );
  }

  const release = {
    versionCodes: [String(versionCode)],
    status: releaseStatus,
  };

  if (releaseStatus === 'inProgress') {
    const frac = Number(rolloutFraction);
    if (!Number.isFinite(frac) || frac <= 0 || frac >= 1) {
      throw new Error(
        `Release status "inProgress" requires a rollout fraction strictly between 0 and 1 (got "${rolloutFraction}").`
      );
    }
    release.userFraction = frac;
  }

  const releaseNotes = [];
  if (typeof notesEn === 'string' && notesEn.trim().length > 0) {
    releaseNotes.push({
      language: 'en-US',
      text: notesEn.trim().slice(0, MAX_RELEASE_NOTE_CHARS),
    });
  }
  if (typeof notesLt === 'string' && notesLt.trim().length > 0) {
    releaseNotes.push({
      language: 'lt',
      text: notesLt.trim().slice(0, MAX_RELEASE_NOTE_CHARS),
    });
  }
  if (releaseNotes.length > 0) {
    release.releaseNotes = releaseNotes;
  }

  return {
    track,
    releases: [release],
  };
}

export async function publishBundleToGooglePlay({
  aabBytes,
  packageName = 'lt.zemaitija.kauliukai',
  track = 'alpha',
  releaseStatus = 'completed',
  rolloutFraction,
  notesEn,
  notesLt,
  serviceAccountJson,
  accessToken,
  fetchImpl = fetch,
}) {
  if (!aabBytes || aabBytes.length === 0) {
    throw new Error('AAB byte buffer is empty.');
  }
  if (!hasJarSignatureBlock(aabBytes)) {
    throw new Error('Refusing to upload unsigned .aab bundle (no META-INF/*.RSA|*.EC|*.DSA signature block found).');
  }

  // Validate track payload upfront before opening an AppEdit on Google Play
  buildTrackReleasePayload({
    track,
    versionCode: 1,
    releaseStatus,
    rolloutFraction,
    notesEn,
    notesLt,
  });

  const token = accessToken || (await mintServiceAccountAccessToken(serviceAccountJson, fetchImpl));
  const authHeaders = { Authorization: `Bearer ${token}` };
  const pkgEnc = encodeURIComponent(packageName);
  const baseApi = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkgEnc}/edits`;
  const uploadApi = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${pkgEnc}/edits`;

  // 1. Create AppEdit
  const createRes = await fetchImpl(baseApi, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`Failed to create Play AppEdit (HTTP ${createRes.status}): ${errText}`);
  }
  const edit = await createRes.json();
  const editId = edit?.id;
  if (!editId) {
    throw new Error('Google Play AppEdit response did not include an edit id.');
  }

  // 2. Upload .aab binary
  const uploadRes = await fetchImpl(`${uploadApi}/${encodeURIComponent(editId)}/bundles?uploadType=media`, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/octet-stream',
    },
    body: aabBytes,
  });
  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Failed to upload .aab bundle (HTTP ${uploadRes.status}): ${errText}`);
  }
  const bundleInfo = await uploadRes.json();
  const versionCode = bundleInfo?.versionCode;
  if (versionCode === undefined || versionCode === null) {
    throw new Error('Google Play bundle upload did not return a versionCode.');
  }

  // 3. Assign bundle versionCode to target track
  const trackPayload = buildTrackReleasePayload({
    track,
    versionCode,
    releaseStatus,
    rolloutFraction,
    notesEn,
    notesLt,
  });
  const trackRes = await fetchImpl(
    `${baseApi}/${encodeURIComponent(editId)}/tracks/${encodeURIComponent(track)}`,
    {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(trackPayload),
    }
  );
  if (!trackRes.ok) {
    const errText = await trackRes.text().catch(() => '');
    throw new Error(`Failed to assign versionCode ${versionCode} to track "${track}" (HTTP ${trackRes.status}): ${errText}`);
  }

  // 4. Commit AppEdit (retry with ?changesNotSentForReview=true if app is in draft/manual-review mode)
  const commitUrl = `${baseApi}/${encodeURIComponent(editId)}:commit`;
  let changesNotSentForReview = false;
  let commitRes = await fetchImpl(commitUrl, {
    method: 'POST',
    headers: authHeaders,
  });

  if (!commitRes.ok) {
    const errText = await commitRes.text().catch(() => '');
    if (commitRes.status === 400 && errText.includes('changesNotSentForReview')) {
      changesNotSentForReview = true;
      commitRes = await fetchImpl(`${commitUrl}?changesNotSentForReview=true`, {
        method: 'POST',
        headers: authHeaders,
      });
      if (!commitRes.ok) {
        const retryErr = await commitRes.text().catch(() => '');
        throw new Error(`Failed to commit Play AppEdit with changesNotSentForReview=true (HTTP ${commitRes.status}): ${retryErr}`);
      }
    } else {
      throw new Error(`Failed to commit Play AppEdit (HTTP ${commitRes.status}): ${errText}`);
    }
  }

  return {
    editId,
    packageName,
    track,
    releaseStatus,
    versionCode: Number(versionCode),
    sha256: bundleInfo.sha256 || null,
    changesNotSentForReview,
  };
}

function resolveAabPath(inputPath) {
  const resolved = resolve(inputPath);
  if (!existsSync(resolved)) {
    throw new Error(`AAB path does not exist: ${resolved}`);
  }
  if (statSync(resolved).isDirectory()) {
    const aabs = readdirSync(resolved).filter((f) => f.endsWith('.aab'));
    if (aabs.length === 0) {
      throw new Error(`No .aab file found inside directory: ${resolved}`);
    }
    return join(resolved, aabs[0]);
  }
  return resolved;
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--aab' && next) {
      out.aab = next;
      i++;
    } else if (arg === '--package' && next) {
      out.packageName = next;
      i++;
    } else if (arg === '--track' && next) {
      out.track = next;
      i++;
    } else if (arg === '--status' && next) {
      out.releaseStatus = next;
      i++;
    } else if (arg === '--fraction' && next) {
      out.rolloutFraction = next;
      i++;
    } else if (arg === '--notes-en' && next) {
      out.notesEn = next;
      i++;
    } else if (arg === '--notes-lt' && next) {
      out.notesLt = next;
      i++;
    }
  }
  return out;
}

async function runCli() {
  const cli = parseCliArgs(process.argv.slice(2));
  const defaultAab = resolve(
    import.meta.dirname,
    '..',
    'android',
    'app',
    'build',
    'outputs',
    'bundle',
    'release',
    'app-release.aab'
  );
  const aabPath = resolveAabPath(cli.aab || process.env.PLAY_AAB_PATH || defaultAab);
  const serviceAccountRaw =
    process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '';

  if (!serviceAccountRaw.trim()) {
    console.error(
      'Missing GOOGLE_PLAY_SERVICE_ACCOUNT_JSON secret/env var. Configure a Google Play service account JSON key first.'
    );
    process.exit(1);
  }

  const aabBytes = readFileSync(aabPath);
  const result = await publishBundleToGooglePlay({
    aabBytes,
    packageName: cli.packageName || process.env.PLAY_PACKAGE_NAME || 'lt.zemaitija.kauliukai',
    track: cli.track || process.env.PLAY_TRACK || 'alpha',
    releaseStatus: cli.releaseStatus || process.env.PLAY_RELEASE_STATUS || 'completed',
    rolloutFraction: cli.rolloutFraction || process.env.PLAY_ROLLOUT_FRACTION,
    notesEn: cli.notesEn ?? process.env.PLAY_RELEASE_NOTES_EN,
    notesLt: cli.notesLt ?? process.env.PLAY_RELEASE_NOTES_LT,
    serviceAccountJson: serviceAccountRaw,
  });

  console.log(
    `Published ${aabPath} -> ${result.packageName} [${result.track}] versionCode=${result.versionCode} status=${result.releaseStatus}`
  );
  if (result.changesNotSentForReview) {
    console.log(
      'Note: Committed with changesNotSentForReview=true (app is in draft/manual review mode). Submit from Play Console -> Publishing overview when ready.'
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
