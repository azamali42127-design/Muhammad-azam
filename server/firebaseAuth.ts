import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
  provider: string;
}

export class FirebaseTokenError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 401) {
    super(message);
    this.name = 'FirebaseTokenError';
    this.code = code;
    this.status = status;
  }
}

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;
let cachedProjectId: string | null = null;

export function resolveFirebaseProjectId(): string {
  const envId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envId) return envId;

  if (cachedProjectId) return cachedProjectId;

  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
      if (raw.projectId && raw.projectId.trim().length > 0) {
        cachedProjectId = raw.projectId.trim();
        return cachedProjectId;
      }
    }
  } catch {
    // Fall through to error
  }

  throw new FirebaseTokenError(
    'FIREBASE_CONFIG_MISSING',
    'Server is missing FIREBASE_PROJECT_ID / firebase-applet-config.json.',
    500,
  );
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 60 ? Math.min(seconds, 86400) : 3600;
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }

  let res: Response;
  try {
    res = await fetch(GOOGLE_CERTS_URL, {
      method: 'GET',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    if (certCache) return certCache.certs;
    throw new FirebaseTokenError(
      'CERT_FETCH_FAILED',
      'Unable to reach Google signing certificates to verify login token.',
      503,
    );
  }

  if (!res.ok) {
    if (certCache) return certCache.certs;
    throw new FirebaseTokenError(
      'CERT_FETCH_FAILED',
      `Google signing certificate endpoint returned HTTP ${res.status}.`,
      503,
    );
  }

  const certs = (await res.json()) as Record<string, string>;
  if (!certs || typeof certs !== 'object' || Object.keys(certs).length === 0) {
    throw new FirebaseTokenError(
      'CERT_FETCH_FAILED',
      'Google signing certificate response was empty.',
      503,
    );
  }

  const ttlMs = parseMaxAgeSeconds(res.headers.get('cache-control')) * 1000;
  certCache = {
    certs,
    expiresAtMs: now + ttlMs,
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string, label: string): T {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf-8');
    return JSON.parse(json) as T;
  } catch {
    throw new FirebaseTokenError('MALFORMED_TOKEN', `Invalid Firebase ID token ${label}.`, 401);
  }
}

interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface FirebaseJwtPayload {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  firebase?: {
    sign_in_provider?: string;
  };
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options?: { expectedProjectId?: string; certsOverride?: Record<string, string>; nowSec?: number },
): Promise<VerifiedFirebaseUser> {
  const token = idToken?.trim();
  if (!token) {
    throw new FirebaseTokenError('MISSING_TOKEN', 'Firebase ID token is required.', 400);
  }

  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) {
    throw new FirebaseTokenError('MALFORMED_TOKEN', 'Firebase ID token format is invalid.', 401);
  }

  const [headerSeg, payloadSeg, signatureSeg] = parts;
  const header = decodeBase64UrlJson<JwtHeader>(headerSeg, 'header');
  if (header.alg !== 'RS256') {
    throw new FirebaseTokenError('INVALID_ALG', 'Unsupported Firebase token signing algorithm.', 401);
  }
  if (!header.kid || typeof header.kid !== 'string') {
    throw new FirebaseTokenError('MISSING_KID', 'Firebase ID token is missing key identifier (kid).', 401);
  }

  let certs = options?.certsOverride ?? (await fetchGooglePublicCerts(false));
  let pem = certs[header.kid];
  if (!pem && !options?.certsOverride) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new FirebaseTokenError('UNKNOWN_KID', 'Firebase token key ID is not recognized by Google.', 401);
  }

  const signingInput = `${headerSeg}.${payloadSeg}`;
  let signatureValid = false;
  try {
    const signature = Buffer.from(signatureSeg, 'base64url');
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signingInput);
    verifier.end();
    signatureValid = verifier.verify(pem, signature);
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    throw new FirebaseTokenError('INVALID_SIGNATURE', 'Firebase ID token signature verification failed.', 401);
  }

  const payload = decodeBase64UrlJson<FirebaseJwtPayload>(payloadSeg, 'payload');
  const projectId = options?.expectedProjectId ?? resolveFirebaseProjectId();
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const clockSkewSec = 300;

  if (payload.aud !== projectId) {
    throw new FirebaseTokenError('INVALID_AUDIENCE', 'Firebase ID token audience does not match this project.', 401);
  }
  if (payload.iss !== expectedIssuer) {
    throw new FirebaseTokenError('INVALID_ISSUER', 'Firebase ID token issuer is invalid.', 401);
  }
  if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0 || payload.sub.length > 128) {
    throw new FirebaseTokenError('INVALID_SUBJECT', 'Firebase ID token subject (uid) is invalid.', 401);
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - clockSkewSec) {
    throw new FirebaseTokenError('TOKEN_EXPIRED', 'Firebase ID token has expired. Please sign in again.', 401);
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + clockSkewSec) {
    throw new FirebaseTokenError('INVALID_IAT', 'Firebase ID token issued-at time is invalid.', 401);
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + clockSkewSec) {
    throw new FirebaseTokenError('INVALID_AUTH_TIME', 'Firebase ID token authentication time is in the future.', 401);
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) {
    throw new FirebaseTokenError('EMAIL_MISSING', 'Firebase account did not provide a valid email address.', 401);
  }
  if (payload.email_verified !== true) {
    throw new FirebaseTokenError('EMAIL_NOT_VERIFIED', 'Please verify your Google email address before signing in.', 403);
  }

  return {
    uid: payload.sub.trim(),
    email,
    emailVerified: true,
    name: (typeof payload.name === 'string' && payload.name.trim()) ? payload.name.trim() : email.split('@')[0],
    picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    provider: payload.firebase?.sign_in_provider ?? 'google.com',
  };
}
