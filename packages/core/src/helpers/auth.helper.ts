import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { JWTPayload, RefreshTokenData } from '../types/auth.types.js';
import { AuthError } from '../errors/auth-error.js';
import { resolveConfig, type CredConfig } from '../config.js';

export interface GeneratedToken {
  rawToken: string;
  hashedToken: string;
  lookupId: string;
}

export interface ParsedToken {
  lookupId: string;
  secret: string;
}

/**
 * Splits a raw token into its public lookup id and secret. The lookup id is
 * only used to find the stored record; bcrypt protects the secret.
 */
export const parseToken = (rawToken: string): ParsedToken | null => {
  const separator = rawToken.indexOf('.');
  if (separator <= 0 || separator === rawToken.length - 1) return null;
  return {
    lookupId: rawToken.slice(0, separator),
    secret: rawToken.slice(separator + 1)
  };
};

export const parseTokenLookupId = (rawToken: string): string | null => {
  return parseToken(rawToken)?.lookupId ?? null;
};

/**
 * Hashes a token with bcrypt. Unlike a plain digest, a bcrypt hash is salted,
 * so callers must use `verifyToken` rather than comparing hashes for equality.
 */
export const hashToken = async (
  token: string,
  config: Partial<CredConfig> = {}
): Promise<string> => {
  return bcrypt.hash(token, resolveConfig(config).tokenHashRounds);
};

export const verifyToken = async (token: string, hashedToken: string): Promise<boolean> => {
  return bcrypt.compare(token, hashedToken);
};

/**
 * Verifies the secret portion of a raw token against a stored bcrypt hash.
 * Returns false for malformed tokens instead of throwing.
 */
export const verifyRawToken = async (rawToken: string, hashedToken: string): Promise<boolean> => {
  const parsed = parseToken(rawToken);
  return parsed ? verifyToken(parsed.secret, hashedToken) : false;
};

export const generateToken = async (
  secretBytes = 32,
  config: Partial<CredConfig> = {}
): Promise<GeneratedToken> => {
  const lookupId = crypto.randomBytes(16).toString('hex');
  const secret = crypto.randomBytes(secretBytes).toString('hex');
  const rawToken = `${lookupId}.${secret}`;
  // Hash only the secret: bcrypt truncates inputs at 72 bytes, while the full
  // raw token is longer. The random lookup id already identifies the record.
  const hashedToken = await hashToken(secret, config);

  return { rawToken, hashedToken, lookupId };
};

export const generateRefreshTokenData = async (
  config: Partial<CredConfig> = {}
): Promise<RefreshTokenData> => {
  const { rawToken, hashedToken, lookupId } = await generateToken(32, config);
  const family = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + resolveConfig(config).refreshTokenTtlMs);

  return { rawToken, family, hashedToken, expiresAt, lookupId };
};

const PLACEHOLDER_SECRET_PATTERN =
  /(?:changeme|change-me|placeholder|example|your[-_]?(?:jwt[-_]?)?secret|replace[-_]?me|test[-_]?secret|jwt[-_]?secret|supersecret)/i;

const shannonEntropyBitsPerChar = (value: string): number => {
  const counts = new Map<string, number>();
  for (const char of value) {
    counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let bits = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    bits -= probability * Math.log2(probability);
  }
  return bits;
};

export function assertJwtSecret(secret: unknown): asserts secret is string {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('cred-kit: jwtSecret is required and must be a non-empty string');
  }
  // HS256 keys should carry at least 256 bits of entropy (RFC 7518 §3.2).
  if (secret.length < 32) {
    throw new Error('cred-kit: jwtSecret must be at least 32 characters');
  }
  if (secret.length > 1024) {
    throw new Error('cred-kit: jwtSecret must be at most 1024 characters');
  }
  if (/\s/.test(secret)) {
    throw new Error('cred-kit: jwtSecret must not contain whitespace');
  }
  if (PLACEHOLDER_SECRET_PATTERN.test(secret)) {
    throw new Error(
      'cred-kit: jwtSecret appears to be a placeholder or example value; generate a random secret'
    );
  }
  const distinct = new Set(secret).size;
  const entropyBits = shannonEntropyBitsPerChar(secret) * secret.length;
  if (distinct < 10 || entropyBits < 128) {
    throw new Error(
      'cred-kit: jwtSecret has insufficient entropy; use a random 32-byte value (for example base64url)'
    );
  }
}

export const generateAccessToken = (
  user: { id: string; email: string; username: string; tokenVersion: number },
  secret: string,
  config: Partial<CredConfig> = {}
): string => {
  assertJwtSecret(secret);
  const cfg = resolveConfig(config);

  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      username: user.username,
      tokenType: 'access',
      tokenVersion: user.tokenVersion
    } satisfies Omit<JWTPayload, 'jti' | 'iss' | 'aud' | 'iat' | 'exp'>,
    secret,
    {
      expiresIn: cfg.accessTokenExpiry as jwt.SignOptions['expiresIn'],
      algorithm: 'HS256',
      issuer: cfg.jwtIssuer,
      audience: cfg.jwtAudience,
      jwtid: crypto.randomUUID()
    }
  );
};

/**
 * Verifies an access token and returns its payload.
 * Throws `AuthError('INVALID_TOKEN')` when the token is missing, malformed,
 * expired, has the wrong issuer/audience, or is not an access token.
 */
export const verifyAccessToken = (
  token: string,
  secret: string,
  config: Partial<CredConfig> = {}
): JWTPayload => {
  if (!token) {
    throw new AuthError('INVALID_TOKEN', 'Unauthorized', 401);
  }

  try {
    const cfg = resolveConfig(config);
    const decoded = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      issuer: cfg.jwtIssuer,
      audience: cfg.jwtAudience
    }) as JWTPayload;

    if (
      decoded.tokenType !== 'access' ||
      typeof decoded.id !== 'string' ||
      decoded.id.length === 0 ||
      typeof decoded.email !== 'string' ||
      decoded.email.length === 0 ||
      typeof decoded.username !== 'string' ||
      decoded.username.length === 0 ||
      typeof decoded.jti !== 'string' ||
      decoded.jti.length === 0 ||
      typeof decoded.iss !== 'string' ||
      decoded.iss !== cfg.jwtIssuer ||
      (typeof decoded.aud === 'string'
        ? decoded.aud !== cfg.jwtAudience
        : !Array.isArray(decoded.aud) || !decoded.aud.includes(cfg.jwtAudience)) ||
      !Number.isInteger(decoded.tokenVersion) ||
      decoded.tokenVersion < 0
    ) {
      throw new AuthError('INVALID_TOKEN', 'Invalid token', 401);
    }

    return decoded;
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError('INVALID_TOKEN', 'Invalid token', 401);
  }
};

const TOKEN_ENC_SALT = 'cred-kit:stored-token:salt:v1';
const TOKEN_ENC_INFO = 'cred-kit:stored-token:aes-256-gcm';

const deriveStoredTokenKey = (secret: string): Buffer =>
  Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.from(TOKEN_ENC_SALT, 'utf8'),
      Buffer.from(TOKEN_ENC_INFO, 'utf8'),
      32
    )
  );

/**
 * Encrypts a short-lived stored secret (for example a rotated refresh token
 * returned idempotently during the rotation grace window) with a key derived
 * from the JWT secret. The stored value never exposes the raw token.
 */
export const encryptStoredSecret = (plaintext: string, secret: string): string => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveStoredTokenKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
};

export const decryptStoredSecret = (encoded: string, secret: string): string | null => {
  const parts = encoded.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveStoredTokenKey(secret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
};
