export type PlayTrack = 'internal' | 'alpha' | 'beta' | 'production';
export type PlayReleaseStatus = 'completed' | 'draft' | 'inProgress' | 'halted';

export function hasJarSignatureBlock(zipBuffer: Uint8Array): boolean;

export function mintServiceAccountAccessToken(
  serviceAccountJson: string | Record<string, unknown>,
  fetchImpl?: typeof fetch
): Promise<string>;

export function buildTrackReleasePayload(params: {
  track: string;
  versionCode: number | string;
  releaseStatus?: string;
  rolloutFraction?: number | string;
  notesEn?: string;
  notesLt?: string;
}): {
  track: string;
  releases: Array<{
    versionCodes: string[];
    status: string;
    userFraction?: number;
    releaseNotes?: Array<{ language: string; text: string }>;
  }>;
};

export function publishBundleToGooglePlay(params: {
  aabBytes: Uint8Array;
  packageName?: string;
  track?: string;
  releaseStatus?: string;
  rolloutFraction?: number | string;
  notesEn?: string;
  notesLt?: string;
  serviceAccountJson?: string | Record<string, unknown>;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  editId: string;
  packageName: string;
  track: string;
  releaseStatus: string;
  versionCode: number;
  sha256: string | null;
  changesNotSentForReview: boolean;
}>;
