import crypto from 'crypto';
import type { CookieOptions, Response, Request } from 'express';
import type { CredSameSite, ResolvedCredExpressConfig } from '../config.js';
import { authCookiePath } from './path.helper.js';
import { readCookie } from './request.helper.js';

/** OAuth state cookie lifetime (matches the shipped API). */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const OAUTH_STATE_COOKIE = 'oauth_state';
/** httpOnly cookie holding the PKCE code verifier for one OAuth flow. */
export const OAUTH_CODE_VERIFIER_COOKIE = 'oauth_code_verifier';

const REFRESH_TOKEN_ENC_ALGO = 'aes-256-gcm';
const REFRESH_TOKEN_IV_BYTES = 12;
const REFRESH_COOKIE_KEY_SALT = 'cred-kit:refresh-cookie:salt:v1';
const REFRESH_COOKIE_KEY_INFO = 'cred-kit:refresh-cookie:aes-256-gcm';

const currentCookieSecret = (config: ResolvedCredExpressConfig): string =>
  config.cookies.cookieEncryptionKey ?? config.jwtSecret;

/**
 * HKDF-SHA256 with a refresh-cookie-specific context keeps cookie encryption
 * keys cryptographically separated from the JWT signing key even when the
 * host relies on the default derived key.
 */
const deriveRefreshCookieKey = (secret: string, version: number): Buffer =>
  Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.from(REFRESH_COOKIE_KEY_SALT, 'utf8'),
      Buffer.from(`${REFRESH_COOKIE_KEY_INFO}:v${version}`, 'utf8'),
      32
    )
  );

/** Pre-versioned format used before key derivation was introduced. */
const deriveLegacyRefreshCookieKey = (jwtSecret: string): Buffer =>
  crypto.createHash('sha256').update(jwtSecret, 'utf8').digest();

const encryptRefreshTokenForCookie = (
  rawToken: string,
  config: ResolvedCredExpressConfig
): string => {
  const iv = crypto.randomBytes(REFRESH_TOKEN_IV_BYTES);
  const version = config.cookies.cookieKeyVersion;
  const key = deriveRefreshCookieKey(currentCookieSecret(config), version);
  const cipher = crypto.createCipheriv(REFRESH_TOKEN_ENC_ALGO, key, iv);
  const ciphertext = Buffer.concat([cipher.update(rawToken, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v${version}.${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
};

const decryptRefreshTokenFromCookie = (
  encodedValue: string,
  config: ResolvedCredExpressConfig
): string | null => {
  const parts = encodedValue.split('.');

  let key: Buffer;
  let ivB64: string;
  let tagB64: string;
  let ciphertextB64: string;

  if (parts.length === 4 && /^v[1-9]\d*$/.test(parts[0])) {
    const version = Number(parts.slice(0, 1)[0].slice(1));
    if (!Number.isSafeInteger(version) || version <= 0) return null;
    const secret =
      version === config.cookies.cookieKeyVersion
        ? currentCookieSecret(config)
        : config.cookies.cookiePreviousEncryptionKeys[version];
    if (!secret) return null;
    key = deriveRefreshCookieKey(secret, version);
    [, ivB64, tagB64, ciphertextB64] = parts;
  } else if (parts.length === 3) {
    // Backwards compatibility for cookies issued before versioned HKDF keys.
    key = deriveLegacyRefreshCookieKey(config.jwtSecret);
    [ivB64, tagB64, ciphertextB64] = parts;
  } else {
    return null;
  }

  try {
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(ciphertextB64, 'base64url');
    const decipher = crypto.createDecipheriv(REFRESH_TOKEN_ENC_ALGO, key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch {
    return null;
  }
};

const isHostPrefix = (name: string): boolean => name.startsWith('__Host-');

const cookiePathFor = (name: string, fallbackPath: string): string =>
  isHostPrefix(name) ? '/' : fallbackPath;

const commonOptions = (
  config: ResolvedCredExpressConfig,
  sameSite: CredSameSite,
  name?: string
): CookieOptions => ({
  httpOnly: true,
  secure: config.cookies.secure,
  sameSite,
  ...(config.cookies.domain === undefined || (name !== undefined && isHostPrefix(name))
    ? {}
    : { domain: config.cookies.domain })
});

/** OAuth state cookie name; `__Host-` prefixed when secure cookies are enabled. */
export const oauthStateCookieName = (config: ResolvedCredExpressConfig): string =>
  config.cookies.secure ? `__Host-${OAUTH_STATE_COOKIE}` : OAUTH_STATE_COOKIE;

/** PKCE verifier cookie name; `__Host-` prefixed when secure cookies are enabled. */
export const oauthVerifierCookieName = (config: ResolvedCredExpressConfig): string =>
  config.cookies.secure ? `__Host-${OAUTH_CODE_VERIFIER_COOKIE}` : OAUTH_CODE_VERIFIER_COOKIE;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

/**
 * Sets the access and refresh cookies using the host's configured SameSite
 * policy. OAuth callbacks use the same policy instead of silently overriding
 * it.
 */
export const setAuthCookies = (
  res: Response,
  tokens: AuthTokens,
  config: ResolvedCredExpressConfig
): void => {
  const sameSite = config.cookies.sameSite;
  const accessName = config.cookies.accessTokenName;
  const refreshName = config.cookies.refreshTokenName;

  res.cookie(accessName, tokens.accessToken, {
    ...commonOptions(config, sameSite, accessName),
    path: cookiePathFor(accessName, config.cookies.accessTokenPath),
    maxAge: config.cookies.accessTokenMaxAgeMs
  });

  res.cookie(refreshName, encryptRefreshTokenForCookie(tokens.refreshToken, config), {
    ...commonOptions(config, sameSite, refreshName),
    path: cookiePathFor(refreshName, authCookiePath(config.basePath)),
    maxAge: config.cookies.refreshTokenMaxAgeMs
  });
};

/** Clears both auth cookies using the same paths/domain used when setting them. */
export const clearAuthCookies = (res: Response, config: ResolvedCredExpressConfig): void => {
  const accessName = config.cookies.accessTokenName;
  const refreshName = config.cookies.refreshTokenName;

  res.clearCookie(accessName, {
    ...commonOptions(config, config.cookies.sameSite, accessName),
    path: cookiePathFor(accessName, config.cookies.accessTokenPath)
  });

  res.clearCookie(refreshName, {
    ...commonOptions(config, config.cookies.sameSite, refreshName),
    path: cookiePathFor(refreshName, authCookiePath(config.basePath))
  });
};

export const setOAuthStateCookie = (
  res: Response,
  state: string,
  config: ResolvedCredExpressConfig
): void => {
  const name = oauthStateCookieName(config);
  res.cookie(name, state, {
    ...commonOptions(config, 'lax', name),
    httpOnly: true,
    secure: config.cookies.secure,
    path: cookiePathFor(name, authCookiePath(config.basePath)),
    maxAge: OAUTH_STATE_TTL_MS
  });
};

export const clearOAuthStateCookie = (res: Response, config: ResolvedCredExpressConfig): void => {
  const name = oauthStateCookieName(config);
  res.clearCookie(name, {
    ...commonOptions(config, 'lax', name),
    httpOnly: true,
    path: cookiePathFor(name, authCookiePath(config.basePath))
  });
};

export const setOAuthVerifierCookie = (
  res: Response,
  verifier: string,
  config: ResolvedCredExpressConfig
): void => {
  const name = oauthVerifierCookieName(config);
  res.cookie(name, verifier, {
    ...commonOptions(config, 'lax', name),
    httpOnly: true,
    secure: config.cookies.secure,
    path: cookiePathFor(name, authCookiePath(config.basePath)),
    maxAge: OAUTH_STATE_TTL_MS
  });
};

export const clearOAuthVerifierCookie = (
  res: Response,
  config: ResolvedCredExpressConfig
): void => {
  const name = oauthVerifierCookieName(config);
  res.clearCookie(name, {
    ...commonOptions(config, 'lax', name),
    httpOnly: true,
    path: cookiePathFor(name, authCookiePath(config.basePath))
  });
};

export const readRefreshTokenCookie = (
  req: Request,
  config: ResolvedCredExpressConfig
): string | null => {
  const encoded = readCookie(req, config.cookies.refreshTokenName);
  if (encoded === undefined || encoded.length === 0) return null;
  return decryptRefreshTokenFromCookie(encoded, config);
};
