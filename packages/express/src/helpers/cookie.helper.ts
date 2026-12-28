import crypto from 'crypto';
import type { CookieOptions, Response, Request } from 'express';
import type { CredSameSite, ResolvedCredExpressConfig } from '../config.js';
import { authCookiePath } from './path.helper.js';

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

const commonOptions = (
  config: ResolvedCredExpressConfig,
  sameSite: CredSameSite
): CookieOptions => ({
  httpOnly: true,
  secure: config.cookies.secure,
  sameSite,
  ...(config.cookies.domain === undefined ? {} : { domain: config.cookies.domain })
});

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

  res.cookie(config.cookies.accessTokenName, tokens.accessToken, {
    ...commonOptions(config, sameSite),
    path: config.cookies.accessTokenPath,
    maxAge: config.cookies.accessTokenMaxAgeMs
  });

  res.cookie(
    config.cookies.refreshTokenName,
    encryptRefreshTokenForCookie(tokens.refreshToken, config),
    {
      ...commonOptions(config, sameSite),
      path: authCookiePath(config.basePath),
      maxAge: config.cookies.refreshTokenMaxAgeMs
    }
  );
};

/** Clears both auth cookies using the same paths/domain used when setting them. */
export const clearAuthCookies = (res: Response, config: ResolvedCredExpressConfig): void => {
  const options = commonOptions(config, config.cookies.sameSite);

  res.clearCookie(config.cookies.accessTokenName, {
    ...options,
    path: config.cookies.accessTokenPath
  });

  res.clearCookie(config.cookies.refreshTokenName, {
    ...options,
    path: authCookiePath(config.basePath)
  });
};

export const setOAuthStateCookie = (
  res: Response,
  state: string,
  config: ResolvedCredExpressConfig
): void => {
  res.cookie(OAUTH_STATE_COOKIE, state, {
    ...commonOptions(config, 'lax'),
    httpOnly: true,
    secure: config.cookies.secure,
    path: authCookiePath(config.basePath),
    maxAge: OAUTH_STATE_TTL_MS
  });
};

export const clearOAuthStateCookie = (res: Response, config: ResolvedCredExpressConfig): void => {
  res.clearCookie(OAUTH_STATE_COOKIE, {
    ...commonOptions(config, 'lax'),
    httpOnly: true,
    path: authCookiePath(config.basePath)
  });
};

export const setOAuthVerifierCookie = (
  res: Response,
  verifier: string,
  config: ResolvedCredExpressConfig
): void => {
  res.cookie(OAUTH_CODE_VERIFIER_COOKIE, verifier, {
    ...commonOptions(config, 'lax'),
    httpOnly: true,
    secure: config.cookies.secure,
    path: authCookiePath(config.basePath),
    maxAge: OAUTH_STATE_TTL_MS
  });
};

export const clearOAuthVerifierCookie = (
  res: Response,
  config: ResolvedCredExpressConfig
): void => {
  res.clearCookie(OAUTH_CODE_VERIFIER_COOKIE, {
    ...commonOptions(config, 'lax'),
    httpOnly: true,
    path: authCookiePath(config.basePath)
  });
};

export const readRefreshTokenCookie = (
  req: Request,
  config: ResolvedCredExpressConfig
): string | null => {
  const encoded = req.cookies?.[config.cookies.refreshTokenName];
  if (typeof encoded !== 'string' || encoded.length === 0) return null;
  return decryptRefreshTokenFromCookie(encoded, config);
};
